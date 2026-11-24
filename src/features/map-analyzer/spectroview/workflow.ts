import type { Spec } from './client';

export const steps = ['Data', 'Preparation', 'Peak Model', 'Test Fit', 'Map & Results'] as const;
export function preparationKey(path: string, spec: Spec) {
    return JSON.stringify([path, spec.crop ?? null, spec.baseline ?? null]);
}
export function modelKey(path: string, spec: Spec) {
    return JSON.stringify([preparationKey(path, spec), spec.model]);
}
export type ReviewEvent = { at: string; step: string; detail: string; spec: Spec; index: number };
