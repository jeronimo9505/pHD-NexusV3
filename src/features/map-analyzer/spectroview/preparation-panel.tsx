'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { request, type Dataset, type Spec } from './client';
import { baselineHelp, Help } from './help';
import { preparationKey } from './workflow';

const Plot = dynamic(() => import('react-plotly.js'), { ssr: false });
const input = 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
export type Prepared = { index: number; x: number[]; raw: number[]; baseline: number[]; corrected: number[]; channels: number; original_channels: number; saved: false };

export function PreparationPanel({ vaultRoot, h5Path, dataset, index, spec, onChange, onPrepared, onReview, reviewed }: {
    vaultRoot: string; h5Path: string; dataset: Dataset; index: number; spec: Spec; onChange: (spec: Spec) => void;
    onPrepared?: (prepKey: string, index: number) => void;
    onReview: () => void; reviewed: boolean;
}) {
    const [response, setResponse] = useState<{ key: string; value: Prepared } | null>(null);
    const [error, setError] = useState<{ key: string; message: string } | null>(null);
    const onPreparedRef = useRef(onPrepared);
    useEffect(() => {
        onPreparedRef.current = onPrepared;
    }, [onPrepared]);

    const currentPrepKey = preparationKey(h5Path, spec);
    const key = JSON.stringify([currentPrepKey, index]);
    const isExactMatch = response?.key === key;
    const currentError = error?.key === key ? error.message : '';
    const busy = Boolean(vaultRoot && h5Path) && !isExactMatch && !currentError;
    const data = response?.value ?? null;
    const mode = spec.baseline?.mode || 'none';
    const cropMin = spec.crop?.[0] ?? dataset.axis_range[0];
    const cropMax = spec.crop?.[1] ?? dataset.axis_range[1];
    const baselineCoef = spec.baseline?.coef ?? 5;
    const baselineOrder = spec.baseline?.order_max ?? 3;

    useEffect(() => {
        if (!vaultRoot || !h5Path) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            void request<Prepared>('prepare', {
                vault_root: vaultRoot,
                h5_relative_path: h5Path,
                index,
                spec: {
                    crop: [cropMin, cropMax],
                    baseline: { mode: mode === 'none' ? null : mode, coef: baselineCoef, order_max: baselineOrder },
                },
            }, controller.signal).then(value => {
                if (!controller.signal.aborted) {
                    setResponse({ key, value });
                    setError(null);
                    onPreparedRef.current?.(currentPrepKey, index);
                }
            }).catch(reason => {
                if (!controller.signal.aborted) {
                    setError({ key, message: reason instanceof Error ? reason.message : 'Could not compute baseline preview' });
                }
            });
        }, 250);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [vaultRoot, h5Path, index, cropMin, cropMax, mode, baselineCoef, baselineOrder, key, currentPrepKey]);

    return <div className="grid w-full gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-5">
            <section className="space-y-3 rounded-xl border bg-white p-4"><h3 className="font-semibold">2.1 · Spectral Range (Crop)</h3>
                <Help title="What changes when cropping?"><p>Only channels within this interval are used to estimate the baseline and fit peaks. The original file is never modified. Include the bands of interest and enough baseline margin on both sides to define background and peak tails. Changing the range automatically updates the baseline estimation in situ.</p></Help>
                <div className="grid grid-cols-2 gap-3"><label className="text-xs">Minimum ({dataset.axis_units})<input type="number" step="any" className={input} value={cropMin} onChange={event => onChange({ ...spec, crop: [Number(event.target.value), cropMax] })} /></label><label className="text-xs">Maximum ({dataset.axis_units})<input type="number" step="any" className={input} value={cropMax} onChange={event => onChange({ ...spec, crop: [cropMin, Number(event.target.value)] })} /></label></div>
                <button className="text-xs text-indigo-700 underline" onClick={() => onChange({ ...spec, crop: dataset.axis_range })}>Restore full range</button>
            </section>
            <section className="space-y-3 rounded-xl border bg-white p-4"><h3 className="font-semibold">2.2 · Baseline Estimation</h3>
                <label className="block text-xs">Baseline method<select className={input} value={mode} onChange={event => onChange({ ...spec, baseline: { ...spec.baseline, mode: event.target.value === 'none' ? null : event.target.value } })}>{['none', 'arpls', 'airpls', 'asls', 'modpoly'].map(name => <option key={name} value={name}>{name === 'none' ? 'No baseline correction' : name}</option>)}</select></label>
                <p className="text-sm leading-relaxed text-slate-600">{baselineHelp[mode]}</p>
                {mode !== 'none' ? <label className="block text-xs">{mode === 'modpoly' ? 'Polynomial degree' : 'Baseline smoothness · log₁₀ λ'}<input type="number" step={mode === 'modpoly' ? 1 : 0.1} min={0} max={mode === 'modpoly' ? 12 : 15} className={input} value={mode === 'modpoly' ? baselineOrder : baselineCoef} onChange={event => onChange({ ...spec, baseline: { ...spec.baseline, [mode === 'modpoly' ? 'order_max' : 'coef']: Number(event.target.value) } })} /></label> : null}
                <Help title="How to choose and verify the baseline">
                    <p>The corrected signal is Original − Baseline. The baseline curve should follow the slow background contribution you want to remove without cutting into the bands you intend to measure. Check broad bands, valleys, and spectral edges.</p>
                    <p>For arPLS, airPLS, and AsLS, λ = 10^value (e.g. 5 corresponds to 100,000). Increasing it produces a stiffer baseline; decreasing it follows faster variations and may absorb signal of interest. ModPoly uses the polynomial degree instead of λ.</p>
                    <p>The preview updates automatically in situ whenever you change any parameter. When running the full map, the baseline is estimated independently for each spectrum using this recipe—the curve from this test pixel is not copied to other pixels.</p>
                    <a className="text-indigo-700 underline" href="https://pybaselines.readthedocs.io/en/stable/api/Baseline.html" target="_blank" rel="noreferrer">pybaselines method documentation</a>
                </Help>
            </section>
            <button disabled={!isExactMatch || busy} onClick={onReview} className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{reviewed ? 'Preparation verified · Continue to Peak Model →' : 'Confirm preparation & continue to Peak Model →'}</button>
        </div>
        <section className="flex flex-col justify-between space-y-3 rounded-xl border bg-white p-4 xl:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold">2.3 · Before & After Comparison · Spectrum {index}</h3>
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${busy ? 'bg-amber-50 text-amber-700 animate-pulse' : isExactMatch ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                    {busy ? 'Updating baseline in situ…' : isExactMatch ? 'In-situ preview up to date' : 'Waiting for preview…'}
                </span>
            </div>
            {currentError ? <p role="alert" className="text-sm text-rose-700">{currentError}</p> : null}
            {data ? <>
                <div className="w-full overflow-hidden">
                    <Plot className="w-full" style={{ width: '100%', height: '520px' }} data={[
                        { x: data.x, y: data.raw, type: 'scattergl', mode: 'lines', name: 'Original in range', line: { color: '#64748b' } },
                        { x: data.x, y: data.baseline, type: 'scattergl', mode: 'lines', name: 'Estimated baseline', line: { color: '#d97706' } },
                        { x: data.x, y: data.corrected, type: 'scattergl', mode: 'lines', name: 'Corrected signal · original − baseline', yaxis: 'y2', line: { color: '#4f46e5' } },
                    ]} layout={{ autosize: true, height: 520, margin: { l: 65, r: 20, t: 55, b: 50 }, legend: { orientation: 'h', y: 1.12 }, xaxis: { title: { text: dataset.axis_units } }, yaxis: { domain: [0.52, 1], title: { text: dataset.intensity_units } }, yaxis2: { domain: [0, 0.38], title: { text: 'Corrected' }, zeroline: true }, uirevision: `${h5Path}-${index}` }} config={{ responsive: true, displaylogo: false }} useResizeHandler />
                </div>
                <p className="text-xs text-slate-500">{data.channels} of {data.original_channels} channels active. Live in-situ preview; original file is never overwritten.</p>
            </> : <div className="flex h-[520px] items-center justify-center rounded-lg bg-slate-50 p-6 text-sm text-slate-500">Computing in-situ baseline preview for spectrum {index}…</div>}
        </section>
    </div>;
}
