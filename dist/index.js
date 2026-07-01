import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import * as React from 'react';
import CrazyGLWrapper, { useHeroReady } from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';
/* Particle Slider

   A cinematic, auto-playing slider whose background is ONE shared particle
   engine (ParticleStage.tsx). Each slide selects a visualization; when the
   slide advances, the particles MORPH from the old formation into the new one —
   the canvas is never re-created. The foreground is DOM text (heading /
   subheading / CTA) that animates in and out with a per-slide transition, laid
   out in a per-slide composition. Auto-play pauses on interaction and respects
   reduced-motion. */
const ParticleStage = React.lazy(() => import('./ParticleStage'));
const SLIDE_COUNT_MAX = 8;
const TRANSITIONS = ['swish', 'move-up', 'slide-down', 'blur', 'zoom', 'fade', 'clip'];
const LAYOUTS = ['text-left', 'text-right', 'centered', 'bottom-left', 'bottom-center', 'diagonal'];
// The visualization sits OPPOSITE the text: text-left → viz right, text-right →
// viz left, centered → centered, bottom → top, etc. Offsets are in world units.
function vizOffsetFor(layout) {
    switch (layout) {
        case 'text-left': return [1.15, 0];
        case 'text-right': return [-1.15, 0];
        case 'centered': return [0, 0];
        case 'bottom-left': return [0.7, 0.6];
        case 'bottom-center': return [0, 0.65];
        case 'diagonal': return [0.85, -0.55];
        default: return [0, 0];
    }
}
function makeClickHandler(prop) {
    return (e) => {
        if (typeof prop === 'function') {
            e.preventDefault();
            prop(e.nativeEvent);
            return;
        }
        if (typeof prop === 'string' && prop.length > 0) {
            e.preventDefault();
            window.location.href = prop;
        }
    };
}
function ParticleSliderHero(props) {
    const p = props;
    const { rootRef, size, input, reducedMotion, slideCount = 8, autoplaySeconds = 5, particleCount = 6000, particleSize = 1.45, pointerMode = 'repel', pointerStrength = 1, pointerRadius = 0.6, rotationSpeed = 0, baseColor = '#bcd3ff', bgTop = '#0a0e1a', bgBottom = '#05060c', transparent = false, dotStyle = 'dots', headingFontFamily = 'Inherit', onCTAClick, } = p;
    useHeroReady(props);
    // Build the slide list from the flat per-slot props (cheap; recomputed each render).
    const count = Math.max(1, Math.min(SLIDE_COUNT_MAX, Math.round(slideCount) || 8));
    const slides = [];
    for (let i = 1; i <= count; i++) {
        slides.push({
            heading: String(p[`slide${i}Heading`] ?? ''),
            subheading: String(p[`slide${i}Subheading`] ?? ''),
            ctaLabel: String(p[`slide${i}Cta`] ?? ''),
            ctaHref: String(p[`slide${i}CtaHref`] ?? ''),
            viz: String(p[`slide${i}Viz`] ?? 'sphere'),
            transition: TRANSITIONS.includes(p[`slide${i}Transition`]) ? p[`slide${i}Transition`] : 'fade',
            layout: LAYOUTS.includes(p[`slide${i}Layout`]) ? p[`slide${i}Layout`] : 'centered',
            accent: String(p[`slide${i}Accent`] ?? '#7cc7ff'),
            image: String(p[`slide${i}Image`] ?? 'https://crazygl.com/samples/crazygl.png') || 'https://crazygl.com/samples/crazygl.png',
            text: String(p[`slide${i}Text`] ?? 'CrazyGL') || 'CrazyGL',
        });
    }
    const [index, setIndex] = React.useState(0);
    // Live text layers for enter/exit transitions (a tiny transition group).
    const [layers, setLayers] = React.useState(() => [{ key: 0, slide: 0 }]);
    const layerSeq = React.useRef(1);
    const lastAdvanceRef = React.useRef(0);
    const ctaHoverRef = React.useRef(false);
    const go = React.useCallback((next) => {
        const n = ((next % count) + count) % count;
        setIndex((cur) => {
            if (n === cur)
                return cur;
            setLayers((ls) => {
                const k = layerSeq.current++;
                // mark current layers exiting, add the incoming one
                return [...ls.map((l) => ({ ...l, exiting: true })), { key: k, slide: n }];
            });
            return n;
        });
        lastAdvanceRef.current = performance.now();
    }, [count]);
    // prune exited layers shortly after they animate out
    React.useEffect(() => {
        if (layers.length <= 1)
            return;
        const t = setTimeout(() => setLayers((ls) => ls.slice(-1)), 760);
        return () => clearTimeout(t);
    }, [layers]);
    // keep index in range if slideCount shrinks
    React.useEffect(() => { if (index >= count)
        go(0); }, [count, index, go]);
    // Autoplay — keeps advancing even while hovering the hero; only PAUSES while
    // the pointer is over the CTA button (so a reader can click it). Off under
    // reduced motion.
    React.useEffect(() => {
        lastAdvanceRef.current = performance.now();
        const ms = Math.max(2, autoplaySeconds) * 1000;
        const id = setInterval(() => {
            if (reducedMotion)
                return;
            const now = performance.now();
            if (ctaHoverRef.current) {
                lastAdvanceRef.current = now;
                return;
            } // freeze while CTA hovered
            if (now - lastAdvanceRef.current >= ms)
                go(index + 1);
        }, 240);
        return () => clearInterval(id);
    }, [autoplaySeconds, reducedMotion, go, index]);
    const cur = slides[index] ?? slides[0];
    const [offX, offY] = vizOffsetFor(cur.layout);
    const stageProps = {
        rootRef, size, input, reducedMotion: !!reducedMotion,
        viz: cur.viz, accent: cur.accent, baseColor: String(baseColor),
        particleCount: Number(particleCount), particleSize: Number(particleSize),
        pointerMode: String(pointerMode), pointerStrength: Number(pointerStrength), pointerRadius: Number(pointerRadius),
        rotationSpeed: Number(rotationSpeed),
        offsetX: offX, offsetY: offY,
        maskImage: cur.image,
        logoText: cur.text,
        bgTop: String(bgTop), bgBottom: String(bgBottom), transparent: !!transparent,
    };
    const fontStyle = headingFontFamily && headingFontFamily !== 'Inherit'
        ? { ['--cps-font']: `"${headingFontFamily}", Inter, system-ui, sans-serif` } : undefined;
    return (_jsxs("crazygl-stage", { style: {
            position: 'absolute', inset: 0, zIndex: 0, overflow: 'hidden',
            background: transparent ? 'transparent' : `radial-gradient(120% 120% at 50% 0%, ${bgTop}, ${bgBottom})`,
            ...fontStyle,
        }, children: [_jsx(React.Suspense, { fallback: null, children: _jsx(ParticleStage, { ...stageProps }) }), _jsx("crazygl-content", { children: _jsx("cps-deck", { children: layers.map((l) => {
                        const sl = slides[l.slide] ?? slides[0];
                        const exiting = l.exiting;
                        return (_jsxs("cps-textblock", { "data-layout": sl.layout, "data-transition": sl.transition, "data-state": exiting ? 'out' : 'in', children: [_jsx("h1", { children: sl.heading }), sl.subheading ? _jsx("p", { children: sl.subheading }) : null, sl.ctaLabel ? (_jsxs("a", { className: "cps-cta", href: sl.ctaHref || '#', onClick: makeClickHandler(typeof onCTAClick === 'function' ? onCTAClick : sl.ctaHref), onPointerEnter: () => { ctaHoverRef.current = true; }, onPointerLeave: () => { ctaHoverRef.current = false; }, children: [sl.ctaLabel, _jsx("svg", { viewBox: "0 0 24 24", width: "15", height: "15", "aria-hidden": "true", children: _jsx("path", { d: "M5 12h13M13 6l6 6-6 6", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }) })] })) : null] }, l.key));
                    }) }) }), dotStyle !== 'hidden' ? (_jsx("cps-nav", { "data-dot-style": String(dotStyle), children: _jsx("cps-dots", { role: "tablist", children: slides.map((_, i) => (_jsx("button", { className: "cps-dot", "data-active": i === index ? 'true' : 'false', "aria-label": `Go to slide ${i + 1}`, "aria-selected": i === index, onClick: () => go(i), children: _jsx("i", { style: { ['--cps-fill']: (i === index && !reducedMotion) ? `${Math.max(2, autoplaySeconds)}s` : '0s' } }) }, i))) }) })) : null] }));
}
export default function ParticleSlider(props) {
    return _jsx(CrazyGLWrapper, { hero: ParticleSliderHero, metadata: metadata, ...props });
}
export { metadata };
