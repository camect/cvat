# Copyright (C) 2019-2022 Intel Corporation
# Copyright (C) CVAT.ai Corporation
#
# SPDX-License-Identifier: MIT

import shutil
from pathlib import Path

import numpy as np
from PIL import Image

from datumaro.components.dataset import Dataset

from cvat.apps.dataset_manager.bindings import (
    GetCVATDataExtractor,
    detect_dataset,
    import_dm_annotations,
)
from cvat.apps.dataset_manager.util import make_zip_archive

from .registry import dm_env, exporter, importer
from .transformations import (
    EllipsesToMasks,
    MaskToPolygonTransformation,
    RotatedBoxesToPolygons,
)
from .utils import make_colormap


CVAT_BACKGROUND_LABEL = "background"
EXPORT_BACKGROUND_LABEL = "__cvat_background"

DEFAULT_BACKGROUND_COLOR = (255, 255, 255)
TEMP_BACKGROUND_COLOR = (1, 1, 1)

IGNORE_VALUE = 255


def _has_label(instance_data, label_name):
    labels = [
        label
        for _, label in instance_data.meta[instance_data.META_FIELD]["labels"]
    ]
    return any(label["name"] == label_name for label in labels)

def _get_cvat_labels(instance_data):
    return [
        label
        for _, label in instance_data.meta[instance_data.META_FIELD]["labels"]
    ]


def _make_export_colormap(instance_data):
    colormap = make_colormap(instance_data)

    if not _has_label(instance_data, CVAT_BACKGROUND_LABEL):
        colormap[CVAT_BACKGROUND_LABEL] = [
            DEFAULT_BACKGROUND_COLOR,
            [],
            [],
        ]
        return colormap

    _, parts, actions = colormap.pop(CVAT_BACKGROUND_LABEL)

    # Real/unannotated background used temporarily by the VOC exporter.
    colormap[CVAT_BACKGROUND_LABEL] = [
        DEFAULT_BACKGROUND_COLOR,
        [],
        [],
    ]

    # Explicit CVAT "background".
    # Do not use black here because Datumaro/VOC treats black specially
    # as the default VOC background.
    colormap[EXPORT_BACKGROUND_LABEL] = [
        TEMP_BACKGROUND_COLOR,
        parts,
        actions,
    ]

    return colormap


def _build_class_map(instance_data):
    labels = _get_cvat_labels(instance_data)
    label_names = [label["name"] for label in labels]

    if CVAT_BACKGROUND_LABEL not in label_names:
        raise ValueError(
            f'Required label "{CVAT_BACKGROUND_LABEL}" was not found.'
        )

    if EXPORT_BACKGROUND_LABEL in label_names:
        raise ValueError(
            f'Label name "{EXPORT_BACKGROUND_LABEL}" is reserved by the exporter.'
        )

    class_map = {CVAT_BACKGROUND_LABEL: 0}
    next_class_id = 1

    # Keep the original CVAT label order.
    # Example:
    # background -> 0
    # vehicle    -> 1
    # If "person" is added later:
    # person     -> 2
    for label in labels:
        label_name = label["name"]
        if label_name == CVAT_BACKGROUND_LABEL:
            continue

        if next_class_id >= IGNORE_VALUE:
            raise ValueError(
                "Too many segmentation classes. "
                "Class IDs 1-254 are available."
            )
        class_map[label_name] = next_class_id
        next_class_id += 1

    return class_map


def _read_export_labelmap(temp_dir):
    labelmap_path = Path(temp_dir) / "labelmap.txt"

    if not labelmap_path.exists():
        raise RuntimeError(
            f"Missing label map: {labelmap_path}"
        )

    color_map = {}

    for line in labelmap_path.read_text().splitlines():
        line = line.strip()

        if not line or line.startswith("#"):
            continue

        fields = line.split(":", 2)
        if len(fields) < 2:
            continue

        label_name = fields[0]
        color_values = fields[1].split(",")

        if len(color_values) != 3:
            raise ValueError(
                f'Invalid color for label "{label_name}": {fields[1]}'
            )

        color = tuple(int(value) for value in color_values)
        color_map[label_name] = np.asarray(color, dtype = np.uint8)
    return color_map


def _rewrite_labelmap(temp_dir, class_map):
    labelmap_path = Path(temp_dir) / "labelmap.txt"

    if not labelmap_path.exists():
        return

    lines = [
        "# label:color_rgb:parts:actions",
        (
            f"{EXPORT_BACKGROUND_LABEL}:"
            f"{IGNORE_VALUE},{IGNORE_VALUE},{IGNORE_VALUE}::"
        ),
    ]

    for label_name, class_id in sorted(
        class_map.items(),
        key = lambda item: item[1],
    ):
        lines.append(
            f"{label_name}:{class_id},{class_id},{class_id}::"
        )

    labelmap_path.write_text("\n".join(lines) + "\n")


def _convert_to_single_channel(temp_dir, instance_data):
    segmentation_dir = Path(temp_dir) / "SegmentationClass"

    if not segmentation_dir.exists():
        return

    class_map = _build_class_map(instance_data)

    # Read the temporary RGB label map before rewriting it.
    export_color_map = _read_export_labelmap(temp_dir)

    if EXPORT_BACKGROUND_LABEL not in export_color_map:
        raise ValueError(
            f'Export label "{EXPORT_BACKGROUND_LABEL}" was not found '
            "in labelmap.txt."
        )

    explicit_background_color = export_color_map[
        EXPORT_BACKGROUND_LABEL
    ]

    for mask_path in segmentation_dir.rglob("*.png"):
        with Image.open(mask_path) as image:
            mask = np.asarray(image.convert("RGB"))

        # Everything starts as unannotated / ignore.
        output = np.full(mask.shape[:2], IGNORE_VALUE, dtype = np.uint8)

        # Convert normal semantic classes.
        for label_name, class_id in class_map.items():
            if label_name == CVAT_BACKGROUND_LABEL:
                continue

            if label_name not in export_color_map:
                raise ValueError(
                    f'Label "{label_name}" was not found in export labelmap.'
                )

            color = export_color_map[label_name]
            pixels = np.all(mask == color, axis = 2)
            output[pixels] = class_id

        # __cvat_background represents the user's explicitly annotated
        # CVAT "background" label.
        explicit_background = np.all(
            mask == explicit_background_color,
            axis = 2,
        )

        output[explicit_background] = 0
        # A 2-D uint8 array produces a real single-channel PNG.
        Image.fromarray(output).save(mask_path)

    _rewrite_labelmap(temp_dir, class_map)


@exporter(name = "Segmentation mask", ext = "ZIP", version = "1.1")
def _export(dst_file, temp_dir, instance_data, save_images = False):
    with GetCVATDataExtractor(
        instance_data,
        include_images = save_images,
    ) as extractor:
        dataset = Dataset.from_extractors(extractor, env = dm_env)

        if _has_label(instance_data, CVAT_BACKGROUND_LABEL):
            dataset.transform(
                "remap_labels",
                mapping = {
                    CVAT_BACKGROUND_LABEL: EXPORT_BACKGROUND_LABEL,
                },
                default = "keep",
            )

        dataset.transform(RotatedBoxesToPolygons)
        dataset.transform("polygons_to_masks")
        dataset.transform("boxes_to_masks")
        dataset.transform(EllipsesToMasks)
        dataset.transform("merge_instance_segments")

        dataset.export(
            temp_dir,
            "voc_segmentation",
            save_media = save_images,
            apply_colormap = True,
            label_map = _make_export_colormap(instance_data),
        )

    _convert_to_single_channel(temp_dir, instance_data)
    make_zip_archive(temp_dir, dst_file)


@importer(name = "Segmentation mask", ext = "ZIP", version = "1.1")
def _import(
    src_file, temp_dir, instance_data, load_data_callback = None, **kwargs):
    shutil.unpack_archive(src_file.name, temp_dir, "zip")

    detect_dataset(
        temp_dir, format_name = "voc",
        importer = dm_env.importers.get("voc"))

    dataset = Dataset.import_from(temp_dir, "voc", env = dm_env)
    dataset = MaskToPolygonTransformation.convert_dataset(dataset, **kwargs)

    if load_data_callback is not None:
        load_data_callback(dataset, instance_data)
    import_dm_annotations(dataset, instance_data)