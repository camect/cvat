// Copyright (C) 2020-2022 Intel Corporation
// Copyright (C) CVAT.ai Corporation
//
// SPDX-License-Identifier: MIT

import React from 'react';
import Layout from 'antd/lib/layout';

import {
    ActiveControl, Rotation, CombinedState,
} from 'reducers';
import GlobalHotKeys, { KeyMap } from 'utils/mousetrap-react';
import { Canvas, CanvasMode } from 'cvat-canvas-wrapper';
import { LabelType } from 'cvat-core-wrapper';

import { ShortcutScope } from 'utils/enums';
import { registerComponentShortcuts } from 'actions/shortcuts-actions';
import { subKeyMap } from 'utils/component-subkeymap';
import ControlVisibilityObserver, {
    ContainerHeightContext,
} from './control-visibility-observer';
import CursorControl, { Props as CursorControlProps } from './cursor-control';
import ResizeControl, { Props as ResizeControlProps } from './resize-control';
import ToolsControl from './tools-control';
import DrawPolygonControl, { Props as DrawPolygonControlProps } from './draw-polygon-control';
import DrawMaskControl, { Props as DrawMaskControlProps } from './draw-mask-control';

type Label = CombinedState['annotation']['job']['labels'][0];

interface Props {
    canvasInstance: Canvas;
    activeControl: ActiveControl;
    keyMap: KeyMap;
    normalizedKeyMap: Record<string, string>;
    labels: Label[];
    frameData: any;

    updateActiveControl(activeControl: ActiveControl): void;
    rotateFrame(rotation: Rotation): void;
    repeatDrawShape(): void;
    pasteShape(): void;
    resetGroup(): void;
    redrawShape(): void;
}

const componentShortcuts = {
    PASTE_SHAPE: {
        name: 'Paste shape',
        description: 'Paste a shape from internal CVAT clipboard',
        sequences: ['ctrl+v'],
        scope: ShortcutScope.OBJECTS_SIDEBAR,
    },
    SWITCH_DRAW_MODE_STANDARD_CONTROLS: {
        name: 'Draw mode',
        description:
            'Repeat the latest procedure of drawing with the same parameters',
        sequences: ['n'],
        scope: ShortcutScope.STANDARD_WORKSPACE_CONTROLS,
    },
    SWITCH_REDRAW_MODE_STANDARD_CONTROLS: {
        name: 'Redraw shape',
        description: 'Remove selected shape and redraw it from scratch',
        sequences: ['shift+n'],
        scope: ShortcutScope.STANDARD_WORKSPACE_CONTROLS,
    },
};

registerComponentShortcuts(componentShortcuts);

// Keep only the controls needed by the simplified annotation workflow.
const ObservedCursorControl = ControlVisibilityObserver<CursorControlProps>(
    CursorControl,
    'CursorControl',
);
const ObservedResizeControl = ControlVisibilityObserver<ResizeControlProps>(
    ResizeControl,
    'ResizeControl',
);
const ObservedToolsControl = ControlVisibilityObserver(ToolsControl, 'ToolsControl');
const ObservedDrawPolygonControl = ControlVisibilityObserver<DrawPolygonControlProps>(
    DrawPolygonControl,
    'DrawPolygonControl',
);
const ObservedDrawMaskControl = ControlVisibilityObserver<DrawMaskControlProps>(
    DrawMaskControl,
    'DrawMaskControl',
);

export default function ControlsSideBarComponent(props: Props): JSX.Element {
    const {
        activeControl,
        canvasInstance,
        normalizedKeyMap,
        keyMap,
        labels,
        repeatDrawShape,
        pasteShape,
        redrawShape,
        frameData,
    } = props;

    const controlsDisabled = !labels.length || frameData.deleted;
    const withUnspecifiedType = labels.some(
        (label: any) => label.type === 'any' && !label.hasParent,
    );

    let polygonControlVisible = withUnspecifiedType;
    let maskControlVisible = withUnspecifiedType;

    labels.forEach((label: Label) => {
        polygonControlVisible = polygonControlVisible || label.type === LabelType.POLYGON;
        maskControlVisible = maskControlVisible || label.type === LabelType.MASK;
    });

    const containerRef = React.useRef<HTMLDivElement>(null);
    const containerHeightRef = React.useRef<number>(Number.MAX_SAFE_INTEGER);
    const [containerHeight, setContainerHeight] = React.useState(Number.MAX_SAFE_INTEGER);

    React.useEffect(() => {
        const update = (): void => {
            if (containerRef.current) {
                if (containerHeightRef.current !== containerRef.current.offsetHeight) {
                    containerHeightRef.current = containerRef.current.offsetHeight;
                    setContainerHeight(containerRef.current.offsetHeight);
                }
            }
        };

        update();

        if (containerRef.current) {
            const observer = new ResizeObserver(update);
            observer.observe(containerRef.current);

            return () => {
                observer.disconnect();
            };
        }

        return () => {};
    }, []);

    const handleDrawMode = (
        event: KeyboardEvent | undefined,
        action: 'draw' | 'redraw',
    ): void => {
        event?.preventDefault();

        const drawing = [
            ActiveControl.DRAW_POLYGON,
            ActiveControl.DRAW_MASK,
            ActiveControl.AI_TOOLS,
        ].includes(activeControl);
        const editing = canvasInstance.mode() === CanvasMode.EDIT;

        if (!drawing) {
            if (editing) {
                canvasInstance.edit({ enabled: false });
                return;
            }

            canvasInstance.cancel();

            if (action === 'draw') {
                repeatDrawShape();
            } else {
                redrawShape();
            }
        } else {
            if (activeControl === ActiveControl.AI_TOOLS) {
                canvasInstance.interact({ enabled: false });
                return;
            }

            canvasInstance.draw({ enabled: false });
        }
    };

    let handlers: Partial<
        Record<keyof typeof componentShortcuts, (event?: KeyboardEvent) => void>
    > = {};

    if (!controlsDisabled) {
        handlers = {
            PASTE_SHAPE: (event: KeyboardEvent | undefined) => {
                event?.preventDefault();
                canvasInstance.cancel();
                pasteShape();
            },
            SWITCH_DRAW_MODE_STANDARD_CONTROLS: (
                event: KeyboardEvent | undefined,
            ) => {
                handleDrawMode(event, 'draw');
            },
            SWITCH_REDRAW_MODE_STANDARD_CONTROLS: (
                event: KeyboardEvent | undefined,
            ) => {
                handleDrawMode(event, 'redraw');
            },
        };
    }

    return (
        <ContainerHeightContext.Provider value={containerHeight}>
            <Layout.Sider
                ref={containerRef}
                className='cvat-canvas-controls-sidebar'
                theme='light'
                width={44}
            >
                <GlobalHotKeys
                    keyMap={subKeyMap(componentShortcuts, keyMap)}
                    handlers={handlers}
                />

                <ObservedCursorControl
                    cursorShortkey={normalizedKeyMap.CANCEL}
                    canvasInstance={canvasInstance}
                    activeControl={activeControl}
                />

                <ObservedResizeControl
                    canvasInstance={canvasInstance}
                    activeControl={activeControl}
                />

                <hr />

                <ObservedToolsControl />

                {
                    polygonControlVisible && (
                        <ObservedDrawPolygonControl
                            canvasInstance={canvasInstance}
                            isDrawing={activeControl === ActiveControl.DRAW_POLYGON}
                            disabled={controlsDisabled}
                        />
                    )
                }

                {
                    maskControlVisible && (
                        <ObservedDrawMaskControl
                            canvasInstance={canvasInstance}
                            isDrawing={activeControl === ActiveControl.DRAW_MASK}
                            disabled={controlsDisabled}
                        />
                    )
                }
            </Layout.Sider>
        </ContainerHeightContext.Provider>
    );
}
