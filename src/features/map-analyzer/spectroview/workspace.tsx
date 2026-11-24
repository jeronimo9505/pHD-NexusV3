'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { Activity, Download, Play, Save, Square } from 'lucide-react';
import { ModelEditor, makePeak } from './model-editor';
import { ParameterMap } from './parameter-map';
import { SelectionPreview } from './selection-preview';
import { exportRun, request, type Capabilities, type Dataset, type Run, type Spec, type Spectrum, type Preview } from './client';
import { applyPreviewParameters, previewKey } from './preview-state';
import { PreparationPanel } from './preparation-panel';
import { Help, ModelHelp, FitHelp } from './help';
import { steps, preparationKey, modelKey, type ReviewEvent } from './workflow';

const Plot = dynamic(() => import('react-plotly.js'), { ssr: false });
const field = 'mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm';
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40';
const emptySpec: Spec = { model: { peak_models: {} }, baseline: { mode: null, coef: 5, order_max: 3 }, fit_params: { loss: 'linear', fit_negative: false, coef_noise: 0, max_ite: 200 } };

export function SpectroviewWorkspace({ vaultRoot, h5Path }: { vaultRoot: string; h5Path: string }) {
    const [dataset, setDataset] = useState<Dataset | null>(null);
    const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
    const [spec, setSpec] = useState<Spec>(emptySpec);
    const [runs, setRuns] = useState<Run[]>([]);
    const [run, setRun] = useState<Run | null>(null);
    const [index, setIndex] = useState(0);
    const [spectrum, setSpectrum] = useState<Spectrum | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [initialPreview, setInitialPreview] = useState<{ key: string; value: Preview } | null>(null);
    const [fitPreview, setFitPreview] = useState<{ key: string; value: Preview } | null>(null);
    const [previewFailure, setPreviewFailure] = useState<{ key: string; message: string } | null>(null);
    const [showSaved, setShowSaved] = useState(false);
    const [subtractBaseline, setSubtractBaseline] = useState(false);
    const [showComponents, setShowComponents] = useState(true);
    const [clickAdd, setClickAdd] = useState(false);
    const [step, setStep] = useState(0);
    const [preparationReview, setPreparationReview] = useState<{ key: string; index: number; at: string } | null>(null);
    const [modelReview, setModelReview] = useState('');
    const [fitReview, setFitReview] = useState('');
    const [journal, setJournal] = useState<ReviewEvent[]>([]);
    const alive = useRef(true);
    const draftKey = `spectroview-draft-v1:${vaultRoot}:${h5Path}`;
    const currentPreviewKey = previewKey(h5Path, index, spec);
    const fittedPreview = fitPreview?.key === currentPreviewKey ? fitPreview.value : null;
    const draftPreview = fittedPreview ?? (initialPreview?.key === currentPreviewKey ? initialPreview.value : null);
    const previewError = previewFailure?.key === currentPreviewKey ? previewFailure.message : '';
    const prepKey = preparationKey(h5Path, spec);
    const currentModelKey = modelKey(h5Path, spec);
    const prepReady = preparationReview?.key === prepKey;
    const modelReady = prepReady && modelReview === currentModelKey;
    const fitReady = modelReady && fittedPreview?.success && fitReview === currentPreviewKey;
    function record(stage: string, detail: string, recipe = spec, spectrumIndex = index) {
        setJournal(previous => [...previous, { at: new Date().toISOString(), step: stage, detail, spec: structuredClone(recipe), index: spectrumIndex }].slice(-100));
    }
    function navigate(next: number) { setStep(next); setClickAdd(false); setShowSaved(next === 4 && Boolean(run)); }

    useEffect(() => {
        if (!dataset || !capabilities || showSaved || step < 2 || step > 3) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            void request<Preview>('preview', { vault_root: vaultRoot, h5_relative_path: h5Path, index, spec, mode: 'initial' }, controller.signal).then(value => {
                if (!controller.signal.aborted) { setInitialPreview({ key: currentPreviewKey, value }); setPreviewFailure(null); }
            }).catch(reason => { if (!controller.signal.aborted) setPreviewFailure({ key: currentPreviewKey, message: reason.message }); });
        }, 350);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [dataset, capabilities, showSaved, vaultRoot, h5Path, index, spec, currentPreviewKey, step]);

    useEffect(() => {
        alive.current = true;
        const controller = new AbortController();
        const source = { vault_root: vaultRoot, h5_relative_path: h5Path };
        void Promise.all([request<Dataset>('inspect', source, controller.signal), request<Capabilities>('capabilities', {}, controller.signal), request<Run[]>('runs', source, controller.signal)]).then(([data, caps, saved]) => {
            if (controller.signal.aborted) return;
            setDataset(data); setCapabilities(caps); setRuns(saved);
            const latest = saved[0] ?? null;
            setRun(latest);
            let restored: Spec | undefined;
            try {
                const draft = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
                if (draft?.schema_version === 1 && draft.spec?.model?.peak_models) restored = draft.spec;
                if (draft?.workflow?.preparationReview) setPreparationReview(draft.workflow.preparationReview);
                if (typeof draft?.workflow?.modelReview === 'string') setModelReview(draft.workflow.modelReview);
                if (Array.isArray(draft?.workflow?.journal)) setJournal(draft.workflow.journal.slice(-100));
            } catch { /* A damaged UI draft never affects saved analyses. */ }
            setSpec(restored ?? latest?.spec ?? { ...emptySpec, crop: data.axis_range, model: { peak_models: { '0': { Lorentzian: makePeak('Lorentzian', caps.models.Lorentzian, (data.axis_range[0] + data.axis_range[1]) / 2) } } } });
        }).catch(reason => { if (!controller.signal.aborted) setError(String(reason.message)); });
        return () => { alive.current = false; controller.abort(); };
    }, [vaultRoot, h5Path, draftKey]);

    useEffect(() => {
        if (!dataset) return;
        try { localStorage.setItem(draftKey, JSON.stringify({ schema_version: 1, spec, workflow: { preparationReview, modelReview, journal } })); }
        catch { setError('Could not save the local draft. Use Save recipe to persist it in the vault.'); }
    }, [spec, dataset, draftKey, preparationReview, modelReview, journal]);

    const runId = run?.run_id;
    const completed = run?.completed;
    const active = Boolean(run?.worker_active);
    useEffect(() => {
        if (!runId || !active) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout>;
        const poll = async () => {
            try {
                const updated = await request<Run>('status', { vault_root: vaultRoot, run_id: runId }, controller.signal);
                if (controller.signal.aborted) return;
                setRun(updated);
                setRuns(previous => previous.map(item => item.run_id === updated.run_id ? updated : item));
                if (updated.worker_active) timer = setTimeout(poll, 1200);
            } catch (reason) {
                if (!controller.signal.aborted) { setError(reason instanceof Error ? reason.message : 'Could not read progress'); timer = setTimeout(poll, 3000); }
            }
        };
        void poll();
        return () => { controller.abort(); clearTimeout(timer); };
    }, [runId, active, vaultRoot]);

    useEffect(() => {
        if (!dataset) return;
        const controller = new AbortController();
        setSpectrum(null);
        void request<Spectrum>('spectrum', { vault_root: vaultRoot, h5_relative_path: h5Path, index, run_id: runId }, controller.signal).then(data => {
            if (!controller.signal.aborted) setSpectrum(data);
        }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
        return () => controller.abort();
    }, [dataset, vaultRoot, h5Path, index, runId, completed]);

    async function action(operation: () => Promise<void>) {
        setBusy(true); setError('');
        try { await operation(); }
        catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : 'Operation failed'); }
        finally { if (alive.current) setBusy(false); }
    }
    async function save(start: boolean) {
        if (start && !fitReady) throw new Error('Confirm preparation, peak model, and test fit review before processing the full map.');
        const saved = await request<Run>('create', { vault_root: vaultRoot, h5_relative_path: h5Path, spec, workflow: { schema_version: 1, preparation_reviewed: prepReady, model_reviewed: modelReady, fit_reviewed: Boolean(fitReady), review_index: index, journal } });
        if (!alive.current) return;
        setRuns(previous => [saved, ...previous]); setRun(saved);
        record('Saved', `Recipe saved in analysis ${saved.run_id}`);
        if (start) {
            setShowSaved(true);
            setStep(4);
            const running = await request<Run>('start', { vault_root: vaultRoot, run_id: saved.run_id });
            if (alive.current) setRun(running);
        }
    }
    async function fitSelected() {
        if (!modelReady) throw new Error('Review preparation and peak model before fitting.');
        const key = currentPreviewKey;
        setShowSaved(false);
        const value = await request<Preview>('preview', { vault_root: vaultRoot, h5_relative_path: h5Path, index, spec, mode: 'fit' });
        if (alive.current) { setFitPreview({ key, value }); setPreviewFailure(null); setFitReview(''); record('Test Fit', `Spectrum ${index}: ${value.status}`); }
    }
    function addFromPlot(x: number, y: number) {
        if (!capabilities || !Number.isFinite(x) || !Number.isFinite(y)) return;
        const hints = makePeak('Lorentzian', capabilities.models.Lorentzian, x);
        let baseline = 0;
        if (!subtractBaseline && draftPreview) {
            const nearest = draftPreview.x.reduce((best, value, i, values) => Math.abs(value - x) < Math.abs(values[best] - x) ? i : best, 0);
            baseline = draftPreview.baseline[nearest] ?? 0;
        }
        hints.ampli.value = Math.max(0.001, y - baseline);
        setSpec(previous => ({ ...previous, model: { peak_models: { ...previous.model.peak_models, [String(Object.keys(previous.model.peak_models).length)]: { Lorentzian: hints } } } }));
        setShowSaved(false);
    }
    const dirty = run && JSON.stringify(spec) !== JSON.stringify(run.spec);
    const displayedPreview = step === 2 ? (initialPreview?.key === currentPreviewKey ? initialPreview.value : null) : draftPreview;
    const displayFitted = step !== 2 && fittedPreview;
    const fit = showSaved ? spectrum?.fit : displayedPreview;
    const previewComponents = showComponents ? fit?.components ?? [] : [];
    const center = dataset ? (dataset.axis_range[0] + dataset.axis_range[1]) / 2 : 1580;

    const statuses = [dataset ? 'Loaded' : 'Pending', prepReady ? 'Reviewed' : preparationReview ? 'Modified · review' : 'Pending', modelReady ? 'Reviewed' : 'Pending', fitReady ? 'Reviewed' : fittedPreview ? 'Computed · review' : 'Pending', run ? `${run.state} · ${run.completed}/${run.source.n_spectra}` : 'Not executed'];

    const inspectorSection = (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">Spectrum & Fit Inspector</h3>
                <label className="flex items-center gap-2 text-xs">Spectrum index<input className="w-24 rounded-md border border-slate-200 p-2" type="number" min={0} max={(dataset?.n_spectra ?? 1) - 1} value={index} onChange={event => setIndex(Math.max(0, Math.min((dataset?.n_spectra ?? 1) - 1, Math.floor(Number(event.target.value)))))} /></label>
            </div>
            <div className="my-3 flex flex-wrap items-center gap-3 text-xs">
                <button className={button} aria-pressed={!showSaved} onClick={() => setShowSaved(false)}>Current model / preview</button><button className={button} aria-pressed={showSaved} disabled={!run || step !== 4} onClick={() => setShowSaved(true)}>Saved result</button>
                <label className="flex items-center gap-1"><input type="checkbox" checked={subtractBaseline} onChange={event => setSubtractBaseline(event.target.checked)} />Show baseline-subtracted signal</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={showComponents} onChange={event => setShowComponents(event.target.checked)} />Components</label>
                <button className={button} aria-pressed={clickAdd} disabled={busy || showSaved || step !== 2} onClick={() => setClickAdd(!clickAdd)}>{clickAdd ? 'Click on the signal to add a peak' : 'Add peak from curve'}</button>
            </div>
            {!showSaved && previewError ? <p role="alert" className="mb-2 text-xs text-rose-700">{previewError}</p> : null}
            {spectrum ? <div className="w-full overflow-hidden"><Plot className="w-full" style={{ width: '100%', height: '440px' }} data={[
                { x: subtractBaseline && fit ? fit.x : spectrum.x, y: subtractBaseline && fit ? fit.best.map((value, i) => value === null || fit.residual[i] === null ? null : value + fit.residual[i]!) : spectrum.raw, name: subtractBaseline && fit ? 'Corrected signal' : 'Original', type: 'scattergl', mode: 'lines', line: { color: '#94a3b8', width: 1 } },
                ...(fit ? [
                    { x: fit.x, y: subtractBaseline ? fit.best : fit.best.map((v, i) => v === null || fit.baseline[i] === null ? null : v + fit.baseline[i]!), name: !showSaved && !displayFitted ? 'Initial model' : 'Best fit', type: 'scattergl' as const, mode: 'lines' as const, line: { color: '#4f46e5', width: 2 } },
                    ...(!subtractBaseline ? [{ x: fit.x, y: fit.baseline, name: 'Baseline', type: 'scattergl' as const, mode: 'lines' as const, line: { color: '#f59e0b', width: 1 } }] : []),
                    ...previewComponents.map((component, j) => ({ x: fit.x, y: subtractBaseline ? component : component.map((v, i) => v === null || fit.baseline[i] === null ? null : v + fit.baseline[i]!), name: `P${j + 1}${subtractBaseline ? '' : ' + baseline'}`, type: 'scattergl' as const, mode: 'lines' as const, line: { width: 1, dash: 'dot' as const } })),
                    { x: fit.x, y: fit.residual, name: 'Residual', type: 'scattergl' as const, mode: 'lines' as const, yaxis: 'y2', line: { color: '#e11d48', width: 1 } },
                ] : []),
            ]} layout={{ autosize: true, height: 440, margin: { l: 55, r: 15, t: 55, b: 45 }, paper_bgcolor: 'white', plot_bgcolor: 'white', font: { size: 11, color: '#64748b' }, legend: { orientation: 'h', y: 1.15 }, xaxis: { title: { text: dataset?.axis_units } }, yaxis: { domain: [0.28, 1], title: { text: dataset?.intensity_units } }, yaxis2: { domain: [0, 0.18], title: { text: 'Residual' } }, uirevision: `${h5Path}-${index}` }} config={{ responsive: true, displaylogo: false }} useResizeHandler onClick={event => {
                const point = event.points[0];
                if (clickAdd && !showSaved && !busy && point?.curveNumber === 0) addFromPlot(Number(point.x), Number(point.y));
            }} /></div> : <div className="flex h-80 items-center justify-center text-sm text-slate-400">{dataset ? 'Loading spectrum…' : 'Waiting for acquisition…'}</div>}
            <p className="text-xs text-slate-500">{showSaved ? (fit ? `Saved result: ${fit.status}` : 'This spectrum does not have a saved fit yet.') : displayedPreview ? `${displayFitted ? 'Test fit computed (not saved)' : 'Initial model (unoptimized)'}: ${displayedPreview.status}` : 'Updating preview…'}</p>
            {fit && (showSaved || displayFitted) ? <div className="mt-3 flex flex-wrap items-center gap-3 text-xs"><span>R²: {fit.r_squared?.toFixed(5) ?? '—'}</span><span>RMSE: {fit.rmse?.toPrecision(5) ?? '—'}</span>{!showSaved && displayFitted && fittedPreview ? <button className={button} disabled={busy || !fittedPreview.success} onClick={() => { setSpec(applyPreviewParameters(spec, fittedPreview.parameters)); record('Seeds', 'Fitted values adopted as initial seeds; model requires review'); navigate(2); }}>Adopt fitted values as seeds & return to Peak Model</button> : null}</div> : null}
            {!showSaved ? <p className="mt-2 text-xs text-slate-500">Review components, residuals, and bounds. Changing the recipe invalidates this test; single-spectrum convergence does not automatically validate the entire map.</p> : null}
            {fit ? <div className="mt-3 flex flex-wrap gap-2">{Object.entries(fit.parameters).map(([name, value]) => <span key={name} className="rounded-md bg-slate-50 px-2 py-1 text-xs">{name}: {value === null ? '—' : value.toPrecision(6)}</span>)}</div> : null}
        </section>
    );

    return <div className="flex h-full w-full flex-1 min-w-0 min-h-0 flex-col bg-slate-50 text-slate-800">
        <header className="shrink-0 border-b bg-white px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 font-semibold"><Activity size={18} className="text-indigo-600" />SPECTROview · Guided Analysis</h2><p className="mt-1 text-xs text-slate-500">{dataset ? `${dataset.n_spectra.toLocaleString()} spectra · ${dataset.n_channels} channels · engine ${capabilities?.version ?? '…'}` : 'Connecting to local engine…'}</p></div><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-700">Step {step + 1} of 5</span></div>
            <nav aria-label="Analysis steps" className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-5">{steps.map((label, i) => <button key={label} onClick={() => navigate(i)} aria-current={step === i ? 'step' : undefined} className={`rounded-lg border px-3 py-2 text-left ${step === i ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-600'}`}><span className="block text-sm font-semibold">{i + 1}. {label}</span><span className="mt-1 block text-xs">{statuses[i]}</span></button>)}</nav>
        </header>
        {error ? <div role="alert" className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">{error}</div> : null}
        <div className="min-h-0 w-full flex-1 overflow-auto p-4">
            <div className="w-full space-y-4">
                <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4"><div><h3 className="font-semibold">{step + 1}. {steps[step]}</h3><p className="mt-1 text-sm text-slate-600">{[
                    'Inspect the acquisition metadata and select a reference spectrum to begin.',
                    'Select the spectral range and baseline method; changes execute in situ automatically.',
                    'Define peak components and constraints; inspect the initial model curve.',
                    'Fit one or multiple test spectra and inspect residuals before map execution.',
                    'Execute a new full-map run or inspect previously saved analyses.',
                ][step]}</p></div><label className="text-xs">Review spectrum (0-based index)<input className="ml-2 w-24 rounded-lg border p-2" type="number" min={0} max={(dataset?.n_spectra ?? 1) - 1} value={index} onChange={event => setIndex(Math.max(0, Math.min((dataset?.n_spectra ?? 1) - 1, Math.floor(Number(event.target.value)))))} /></label></section>
                {step === 0 ? <div className="grid w-full gap-4 xl:grid-cols-12">
                    <div className="space-y-4 xl:col-span-4">
                        <section className="space-y-3 rounded-xl border bg-white p-4">
                            <h4 className="text-sm font-semibold">Acquisition Summary</h4>
                            <p className="break-all text-xs text-slate-500">{h5Path}</p>
                            <p className="text-sm">Available range: <strong>{dataset?.axis_range.join(' — ')} {dataset?.axis_units}</strong></p>
                            <p className="text-sm">Intensity units: <strong>{dataset?.intensity_units}</strong></p>
                            <p className="text-sm">Spectra count: <strong>{dataset?.n_spectra.toLocaleString()}</strong> ({dataset?.n_channels} channels)</p>
                            <button className={`${button} w-full bg-indigo-600 py-2.5 text-white`} disabled={!dataset} onClick={() => { record('Data', 'Acquisition reviewed'); navigate(1); }}>Continue to Preparation →</button>
                        </section>
                        <Help title="What data is loaded and what is preserved"><p>Uses the active acquisition selected in the Nexus library. Each index identifies an original row—it is not a physical coordinate. Verify units, spectral range, and provenance, especially if the file was already preprocessed.</p><p>Previews are computed in memory. Saved runs store the recipe, source identity, and block checkpoints in the vault. The source HDF5 acquisition is opened strictly read-only. Review history is also cached in your local browser draft.</p></Help>
                        {dataset?.warnings.map(warning => <p key={warning} className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{warning}</p>)}
                    </div>
                    <section className="rounded-xl border bg-white p-4 xl:col-span-8">
                        <h4 className="mb-2 text-sm font-semibold">Raw Reference Spectrum · Index {index}</h4>
                        {spectrum ? <div className="w-full overflow-hidden"><Plot className="w-full" style={{ width: '100%', height: '460px' }} data={[{ x: spectrum.x, y: spectrum.raw, type: 'scattergl', mode: 'lines', name: 'Original', line: { color: '#64748b' } }]} layout={{ autosize: true, height: 460, margin: { l: 60, r: 20, t: 20, b: 50 }, xaxis: { title: { text: dataset?.axis_units } }, yaxis: { title: { text: dataset?.intensity_units } } }} config={{ responsive: true, displaylogo: false }} useResizeHandler /></div> : <div className="flex h-[460px] items-center justify-center text-sm text-slate-400">Loading spectrum…</div>}
                    </section>
                </div> : null}
                {step === 1 && dataset ? <PreparationPanel vaultRoot={vaultRoot} h5Path={h5Path} dataset={dataset} index={index} spec={spec} onChange={setSpec} reviewed={prepReady} onPrepared={(computedPrepKey, computedIndex) => {
                    setPreparationReview(prev => prev?.key === computedPrepKey ? prev : { key: computedPrepKey, index: computedIndex, at: new Date().toISOString() });
                }} onReview={() => { setPreparationReview({ key: prepKey, index, at: new Date().toISOString() }); record('Preparation', `Range and baseline (${spec.baseline?.mode ?? 'none'}) reviewed`); navigate(2); }} /> : null}
                {step === 2 ? <div className="grid w-full gap-4 xl:grid-cols-12">
                    <div className="space-y-4 xl:col-span-6">
                        <ModelHelp />
                        {!prepReady ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">Before testing the model, go back to Preparation to verify the current baseline preview.</p> : null}
                        {capabilities ? <ModelEditor model={spec.model} registry={capabilities.models} center={center} onChange={model => setSpec({ ...spec, model })} /> : null}
                        <button className={`${button} w-full bg-indigo-600 py-2.5 text-white`} disabled={!prepReady || initialPreview?.key !== currentPreviewKey || !initialPreview.value.success} onClick={() => { setModelReview(currentModelKey); record('Peak Model', `${Object.keys(spec.model.peak_models).length} components and constraints reviewed`); navigate(3); }}>Model reviewed · Continue to Test Fit →</button>
                    </div>
                    <div className="xl:col-span-6">{inspectorSection}</div>
                </div> : null}
                {step === 3 ? <div className="grid w-full gap-4 xl:grid-cols-12">
                    <div className="space-y-4 xl:col-span-5">
                        <FitHelp />
                        {!modelReady ? <p className="rounded-lg bg-amber-50 p-3 text-sm">Preparation or peak model changed. Review them in Steps 2 and 3 before fitting.</p> : null}
                        <section className="space-y-3 rounded-xl border bg-white p-4"><h3 className="font-semibold">Fit Options</h3><div className="flex flex-wrap items-center gap-4"><label className="text-xs">Loss function<select className={field} value={spec.fit_params?.loss ?? 'linear'} onChange={event => setSpec({ ...spec, fit_params: { ...spec.fit_params, loss: event.target.value } })}>{(capabilities?.losses ?? ['linear']).map(value => <option key={value}>{value}</option>)}</select></label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={spec.fit_params?.fit_negative ?? false} onChange={event => setSpec({ ...spec, fit_params: { ...spec.fit_params, fit_negative: event.target.checked } })} />Include negative corrected intensities</label><button className={`${button} bg-indigo-600 text-white`} disabled={busy || !modelReady} onClick={() => void action(fitSelected)}><Play size={14} />{busy ? 'Fitting…' : `Fit spectrum ${index}`}</button></div><p className="text-xs text-slate-500">Max iterations: {spec.fit_params?.max_ite ?? 200} · Robust scale f_scale: {spec.fit_params?.f_scale ?? 1} · Noise threshold: {spec.fit_params?.coef_noise ?? 0}. Loss and weights do not alter the preparation preview.</p><Help title="Advanced optimizer options"><p>More iterations allow the solver to continue searching, though they do not guarantee convergence. xtol and ftol control parameter and objective tolerances: smaller values require finer changes before stopping. f_scale sets the transition scale for robust losses in residual units.</p><p>Noise coefficient 0 disables the threshold. A positive value excludes points whose 5-channel moving average falls below the coefficient multiplied by the first-difference MAD noise estimate. This adjusts fit weights without saving a smoothed spectrum.</p><div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{([
                            ['max_ite', 'Max iterations', 200, 1], ['f_scale', 'Robust loss scale (f_scale)', 1, 0.000001], ['coef_noise', 'Noise coefficient', 0, 0], ['xtol', 'Parameter tolerance (xtol)', 0.000001, 0.000000000001], ['ftol', 'Objective tolerance (ftol)', 0.000001, 0.000000000001],
                        ] as const).map(([name, label, fallback, minimum]) => <label key={name}>{label}<input className={field} type="number" min={minimum} step={name === 'max_ite' ? 1 : 'any'} value={spec.fit_params?.[name] ?? fallback} onChange={event => setSpec({ ...spec, fit_params: { ...spec.fit_params, [name]: Number(event.target.value) } })} /></label>)}</div></Help></section>
                        {dataset && capabilities && modelReady ? <SelectionPreview vaultRoot={vaultRoot} h5Path={h5Path} spec={spec} count={dataset.n_spectra} currentIndex={index} onInspect={value => { setIndex(value.index); setShowSaved(false); setFitReview(''); setFitPreview({ key: previewKey(h5Path, value.index, spec), value }); record('Selection', `Selection result inspected: ${value.index}, ${value.status}`, spec, value.index); }} /> : null}
                        <section className="space-y-3 rounded-xl border bg-white p-4"><p className="text-sm">Review the curve, residuals, and parameter values before confirming. A high R² with «not_converged» still requires adjusting the model or bounds.</p><button disabled={!modelReady || !fittedPreview?.success || busy || showSaved} className={`${button} w-full bg-emerald-700 py-2.5 text-white`} onClick={() => { setFitReview(currentPreviewKey); record('Fit Review', `Spectrum ${index}, ${fittedPreview?.status}; residuals and parameters reviewed`); navigate(4); }}>Confirm fit review · Continue to Map & Results →</button></section>
                    </div>
                    <div className="xl:col-span-7">{inspectorSection}</div>
                </div> : null}
                {step === 4 ? <div className="grid w-full gap-4 xl:grid-cols-12">
                    <div className="space-y-4 xl:col-span-5">
                        <Help title="What is applied to the map and how it is saved"><p>A new run applies the current recipe to every spectrum independently: crop → individual baseline → weights → peak fit → block results. The test spectrum baseline curve is never copied to the rest of the map. Verify the spectrum count before starting.</p><p>Save recipe creates an analysis record without executing it. Apply to map creates and launches a new background run. Resume uses exclusively the saved run recipe even if your local draft changed. Confirmed blocks are preserved; an interrupted block is recomputed.</p><p>The status map includes failed and pending spectra. The parameter map displays valid converged/evaluated values. CSV export preserves original indices and statuses.</p></Help>
                        <section className="space-y-3 rounded-xl border bg-white p-4"><h3 className="font-semibold">Current Recipe · New Run</h3><p className="text-sm">{spec.crop?.join(' — ')} {dataset?.axis_units} → baseline {spec.baseline?.mode ?? 'none'} → {Object.keys(spec.model.peak_models).length} components → loss {spec.fit_params?.loss ?? 'linear'} → {dataset?.n_spectra} spectra</p><div className="flex flex-wrap gap-2"><button className={button} disabled={busy || !capabilities} onClick={() => void action(() => save(false))}><Save size={14} />Save recipe without running</button><button className={`${button} bg-indigo-600 text-white`} disabled={busy || active || !fitReady} onClick={() => void action(() => save(true))}><Play size={14} />Apply to {dataset?.n_spectra} spectra · New run</button></div>{!fitReady ? <p className="text-xs text-amber-700">To launch a new full-map run, confirm preparation, peak model, and test fit review. You can inspect or resume previous analyses below.</p> : <p className="text-xs text-emerald-700">Recipe reviewed on spectrum {index}; ready to execute across the map.</p>}</section>
                        <section className="space-y-3 rounded-xl border bg-white p-4"><h3 className="font-semibold">Saved Analyses</h3><select aria-label="Saved analysis" className={field} value={runId ?? ''} onChange={event => { const selected = runs.find(item => item.run_id === event.target.value); if (selected) { setRun(selected); setShowSaved(true); } }}><option value="" disabled>No saved analyses</option>{runs.map(item => <option key={item.run_id} value={item.run_id}>{new Date(item.created_at).toLocaleString()} · {item.state}</option>)}</select>
                            {run ? <><p className="text-xs" role="status">{active ? 'Processing' : run.state} · {run.completed}/{run.source.n_spectra} · {run.run_id}</p><p className="text-xs">Saved recipe: baseline {run.spec.baseline?.mode ?? 'none'}, range {run.spec.crop?.join(' — ')}, {Object.keys(run.spec.model.peak_models).length} components.</p><progress className="w-full accent-indigo-600" value={run.completed} max={run.source.n_spectra} aria-label="Processed spectra" />{run.workflow ? <p className="text-xs text-slate-500">Saved workflow state: preparation {run.workflow.preparation_reviewed ? 'reviewed' : 'pending'}, model {run.workflow.model_reviewed ? 'reviewed' : 'pending'}, test fit {run.workflow.fit_reviewed ? 'reviewed' : 'pending'} · spectrum {run.workflow.review_index}.</p> : <p className="text-xs text-slate-500">This earlier analysis does not include guided review metadata.</p>}{run.error ? <p className="text-xs text-rose-700">{run.error}</p> : null}<div className="flex flex-wrap gap-2"><button className={button} disabled={busy || (!active && run.state === 'completed')} onClick={() => void action(async () => { if (active) await request('cancel', { vault_root: vaultRoot, run_id: run.run_id }); else { const updated = await request<Run>('start', { vault_root: vaultRoot, run_id: run.run_id }); if (alive.current) setRun(updated); } })}>{active ? <><Square size={12} />Stop</> : <><Play size={12} />Run / resume saved recipe</>}</button><button className={button} onClick={() => { setSpec(run.spec); setPreparationReview(null); setModelReview(''); setFitReview(''); record('Restore', `Recipe from ${run.run_id} copied to draft for new review`, run.spec); navigate(1); }}>Copy recipe to draft</button><button className={button} disabled={!run.blocks.length || busy} onClick={() => void action(() => exportRun(vaultRoot, run.run_id))}><Download size={14} />Export CSV</button></div></> : null}
                            {dirty ? <p className="text-xs text-amber-700">Current draft differs from this saved analysis. Inspecting and resuming uses the saved recipe.</p> : null}
                        </section>
                        {run ? <ParameterMap key={run.run_id} vaultRoot={vaultRoot} runId={run.run_id} completed={run.completed} onSelect={selected => { setIndex(selected); setShowSaved(true); }} /> : null}
                    </div>
                    <div className="xl:col-span-7">{inspectorSection}</div>
                </div> : null}
                <details className="rounded-xl border bg-white p-4"><summary className="cursor-pointer text-sm font-semibold">ⓘ Traceability · Review History & Saved State</summary><div className="mt-3 space-y-2 text-xs"><p>Preparation: {prepReady ? `reviewed on spectrum ${preparationReview?.index} (${preparationReview?.at})` : 'pending or modified'}. Model: {modelReady ? 'reviewed' : 'pending'}. Current test fit: {fitReady ? 'reviewed' : 'pending'}.</p><p>Local history of the last 100 review actions; each saved analysis retains its own recipe and block checkpoints.</p><ol className="space-y-2">{journal.map((event, i) => <li key={`${event.at}-${i}`}><time>{new Date(event.at).toLocaleString()}</time> · <strong>{event.step}</strong> · {event.detail}<details className="ml-3 mt-1"><summary className="cursor-pointer text-indigo-700">View recipe snapshot</summary><p>Spectrum {event.index} · range {event.spec.crop?.join(' — ')} · baseline {event.spec.baseline?.mode ?? 'none'} · log₁₀ λ {event.spec.baseline?.coef ?? 5} · degree {event.spec.baseline?.order_max ?? 3} · {Object.keys(event.spec.model.peak_models).length} components · loss {event.spec.fit_params?.loss ?? 'linear'}</p></details></li>)}</ol>{!journal.length ? <p>No review steps confirmed yet in this session.</p> : null}</div></details>
                <footer className="flex items-center justify-between gap-3 border-t py-3"><button className={button} disabled={step === 0} onClick={() => navigate(step - 1)}>← Previous step</button><span className="text-xs text-slate-500">You can return to any step at any time. Modifying the recipe requires re-verifying dependent steps.</span></footer>
            </div>
        </div>
    </div>;
}
