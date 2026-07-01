import * as React from 'react';
export type StageProps = {
    rootRef: React.RefObject<HTMLElement | null>;
    size: {
        width: number;
        height: number;
        dpr: number;
    };
    input: {
        x: number;
        y: number;
        active: boolean;
    };
    reducedMotion: boolean;
    viz: string;
    accent: string;
    baseColor: string;
    particleCount: number;
    particleSize: number;
    pointerMode: string;
    pointerStrength: number;
    pointerRadius: number;
    rotationSpeed: number;
    offsetX: number;
    offsetY: number;
    maskImage: string;
    logoText: string;
    bgTop: string;
    bgBottom: string;
    transparent: boolean;
};
export default function ParticleStage(props: StageProps): import("react/jsx-runtime").JSX.Element;
