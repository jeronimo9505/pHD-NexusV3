import type { ReactNode } from 'react';

export function Help({ title, children }: { title: string; children: ReactNode }) {
    return <details className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-3 text-xs leading-relaxed text-slate-700">
        <summary className="cursor-pointer font-semibold text-indigo-700"><span aria-hidden="true" className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-indigo-300">i</span>{title}</summary>
        <div className="mt-3 space-y-2">{children}</div>
    </details>;
}

export const baselineHelp: Record<string, string> = {
    none: 'No baseline is estimated or subtracted: the cropped signal is passed directly to the peak model. Choose this option if your data is already baseline-corrected or does not require background subtraction. Check file provenance to avoid subtracting the baseline twice.',
    arpls: 'arPLS estimates a smooth background using penalized least squares with asymmetric weights updated from the residuals. It follows the background while reducing the influence of positive peaks. Verify that it does not absorb broad bands or cut through the peaks you want to quantify.',
    airpls: 'airPLS iteratively readjusts weights based on residuals, favoring background estimation beneath positive peak contributions. Inspect the spectral edges and signal-free regions carefully: the result depends on both the spectral crop and the chosen smoothness penalty.',
    asls: 'AsLS uses asymmetric least squares with a curvature penalty, weighting points above and below the estimated background differently. Here λ is exposed; asymmetry and remaining parameters use the default values of the pinned engine version.',
    modpoly: 'ModPoly estimates a polynomial background via iterative fitting. The polynomial degree controls flexibility: 0 constant, 1 linear, 2 quadratic. High degrees can absorb real spectral structure. Check the baseline across the entire interval, especially near the boundaries.',
};

export const profileHelp: Record<string, string> = {
    Lorentzian: 'Symmetric profile with extended tails: y = ampli / [1 + 4((x−x0)/fwhm)²]. ampli is the height at x0; fwhm is the full width at half maximum. Useful candidate for isolated homogeneous bands; the chosen lineshape alone does not prove a physical mechanism.',
    Gaussian: 'Symmetric profile with shorter tails: y = ampli · exp[−4 ln(2)((x−x0)/fwhm)²]. ampli is the height and fwhm is the full width at half maximum. Compare tail residuals against other profiles before deciding.',
    PseudoVoigt: 'Linear engine mixture: α·Gaussian + (1−α)·Lorentzian sharing center, height, and width. α=1 is pure Gaussian and α=0 is pure Lorentzian. Not an exact Voigt convolution; do not confuse α with inverted conventions in other packages.',
    GaussianAsym: 'Piecewise Gaussian: fwhm_l controls the left side and fwhm_r the right side, sharing height and center. Total full width at half maximum is (fwhm_l + fwhm_r)/2. Verify that asymmetry is not compensating for overlapping peaks or an inaccurate baseline.',
    LorentzianAsym: 'Piecewise Lorentzian with independent left/right widths. Total full width at half maximum is (fwhm_l + fwhm_r)/2. Adds flexibility, but can also mask an improperly estimated baseline or an unresolved sub-band.',
    Fano: 'Engine formula: ampli·(q+ε)²/(1+ε²), ε=2(x−x0)/fwhm. q controls asymmetry. ampli is a scale factor (not peak height), and x0 does not necessarily coincide with the maximum. The profile approaches ampli far from the center; consider its interaction with the baseline.',
    DecaySingleExp: 'Single exponential decay A·exp(−x/τ)+B. A is amplitude, τ is the decay constant in X-axis units, and B is a constant offset. Designed for time-resolved decay curves; not a standard Raman band profile.',
    DecayBiExp: 'Bi-exponential decay A1·exp(−x/τ1)+A2·exp(−x/τ2)+B. Describes two decay timescales; similar components can be difficult to identify independently. Requires an appropriate axis and experiment.',
};

export function ModelHelp() {
    return <Help title="Models and parameters: building an interpretable fit">
        <p>Start with the smallest number of components that explains the observed bands. Place centers near peak maxima with reasonable initial widths. The initial curve only evaluates your starting parameters—it does not optimize yet.</p>
        <p><strong>Minimum / Maximum:</strong> parameter bounds. <strong>Initial value:</strong> starting seed. <strong>Fixed:</strong> holds the parameter constant. <strong>Expression:</strong> computes the parameter from others (e.g. P1_x0 + 20); it is not an independent free parameter. Invalid or forward dependencies are rejected.</p>
        <p><strong>x0:</strong> center in axis units. <strong>ampli:</strong> height for Gaussian/Lorentzian variants, scale factor for Fano. <strong>fwhm:</strong> width according to the profile definition. Amplitudes are peak heights/scales, not integrated areas.</p>
        {Object.entries(profileHelp).map(([name, detail]) => <details key={name} className="rounded border border-indigo-100 bg-white p-2"><summary className="cursor-pointer font-medium">ⓘ {name}</summary><p className="mt-2">{detail}</p></details>)}
        <p>Profile selection should be supported by the experiment and residual inspection. Changing a peak profile resets its parameters—review them before continuing. Formula source: pinned SPECTROview 26.44.2 engine.</p>
    </Help>;
}

export function FitHelp() {
    return <Help title="What the fit computes and how to review it">
        <p>The engine crops the signal, estimates and subtracts the selected baseline, computes weights, and optimizes free parameters to minimize differences between the baseline-corrected signal and the sum of components. The original file is never modified.</p>
        <p><strong>linear:</strong> standard least-squares loss, sensitive to large outliers. <strong>soft_l1:</strong> smoothly reduces outlier influence. <strong>huber:</strong> quadratic for small residuals and linear for large ones. Robust losses do not replace despiking or fix an inadequate peak model; their effective scale depends on f_scale.</p>
        <p><strong>Include negative corrected intensities:</strong> retains negative points after baseline subtraction. When unchecked, negative points receive zero weight (they are not deleted from the source). Check whether the baseline introduces a systematic negative offset.</p>
        <p><strong>Residual:</strong> corrected signal minus model. Look for systematic structure, shoulders, or poorly fitted tails. <strong>RMSE:</strong> root-mean-square error in intensity units over finite points. <strong>R²:</strong> goodness-of-fit metric that does not by itself guarantee physical validity.</p>
        <p><strong>not_converged:</strong> the optimizer did not confirm convergence even if the curve looks close; check seeds, bounds, components, and spectral range. <strong>evaluated:</strong> all parameters are fixed so the curve was evaluated without optimization. <strong>converged:</strong> met numerical stopping criteria; still requires scientific review.</p>
        <p>Inspect multiple spectra when the map is heterogeneous. Adopting fitted values updates model seeds and requires re-verifying the model. Confirming the review records your decision in the local trace.</p>
    </Help>;
}
