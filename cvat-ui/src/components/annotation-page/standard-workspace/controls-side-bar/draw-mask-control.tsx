// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import Popover from 'antd/lib/popover';
import Icon from '@ant-design/icons';

import { Canvas } from 'cvat-canvas-wrapper';
import { BrushIcon } from 'icons';
import { ObjectType, ShapeType } from 'cvat-core-wrapper';
import { CombinedState } from 'reducers';
import GlobalHotKeys, { KeyMap } from 'utils/mousetrap-react';
import { ShortcutScope } from 'utils/enums';
import { registerComponentShortcuts } from 'actions/shortcuts-actions';
import { subKeyMap } from 'utils/component-subkeymap';
import { rememberObject } from 'actions/annotation-actions';

import CVATTooltip from 'components/common/cvat-tooltip';
import DrawShapePopoverContainer from
    'containers/annotation-page/standard-workspace/controls-side-bar/draw-shape-popover';
import withVisibilityHandling from './handle-popover-visibility';

export interface Props {
    canvasInstance: Canvas;
    isDrawing: boolean;
    disabled?: boolean;
}

const componentShortcuts = {
    START_BRUSH: {
        name: 'Start brush',
        description: 'Start drawing a mask with the brush',
        sequences: ['3'],
        scope: ShortcutScope.STANDARD_WORKSPACE_CONTROLS,
    },
};

registerComponentShortcuts(componentShortcuts);

const CustomPopover = withVisibilityHandling(Popover, 'draw-mask');

function DrawMaskControl(props: Props): JSX.Element {
    const { canvasInstance, isDrawing, disabled } = props;
    const dispatch = useDispatch();
    const {
        keyMap, labels, activeLabelID,
    } = useSelector((state: CombinedState) => ({
        keyMap: state.shortcuts.keyMap as KeyMap,
        labels: state.annotation.job.labels,
        activeLabelID: state.annotation.drawing.activeLabelID,
    }));

    const startBrush = (): void => {
        if (disabled || isDrawing) {
            return;
        }

        const compatibleLabels = labels.filter((label) =>
            ['any', ShapeType.MASK].includes(label.type as string),
        );
        const selectedLabel = compatibleLabels.find((label) => label.id === activeLabelID) ??
            compatibleLabels[0];

        if (!selectedLabel) {
            return;
        }

        canvasInstance.cancel();
        canvasInstance.draw({
            enabled: true,
            shapeType: ShapeType.MASK,
        });

        dispatch(rememberObject({
            activeObjectType: ObjectType.SHAPE,
            activeShapeType: ShapeType.MASK,
            activeLabelID: selectedLabel.id,
        }));
    };

    const dynamicPopoverProps = isDrawing ? {
        overlayStyle: {
            display: 'none',
        },
    } : {};

    const dynamicIconProps = isDrawing ? {
        className: 'cvat-draw-mask-control cvat-active-canvas-control',
        onClick: (): void => {
            canvasInstance.draw({ enabled: false });
        },
    } : {
        className: 'cvat-draw-mask-control',
    };

    const control = disabled ? (
        <Icon
            className='cvat-draw-mask-control cvat-disabled-canvas-control'
            component={BrushIcon}
        />
    ) : (
        <CustomPopover
            {...dynamicPopoverProps}
            overlayClassName='cvat-draw-shape-popover'
            placement='right'
            content={<DrawShapePopoverContainer shapeType={ShapeType.MASK} />}
        >
            <CVATTooltip title='Draw a mask' placement='right'>
                <Icon {...dynamicIconProps} component={BrushIcon} />
            </CVATTooltip>
        </CustomPopover>
    );

    return (
        <>
            <GlobalHotKeys
                keyMap={subKeyMap(componentShortcuts, keyMap)}
                handlers={{
                    START_BRUSH: (event?: KeyboardEvent): void => {
                        event?.preventDefault();
                        startBrush();
                    },
                }}
            />
            {control}
        </>
    );
}

Object.assign(DrawMaskControl, { displayName: 'DrawMaskControl' });
export default React.memo(DrawMaskControl);
