"""Preview crop and baseline without constructing or optimizing a peak model."""
import numpy as np

from .dataset import NexusDataset
from .preview import _numbers


def prepare(vault, source, payload):
    from spectroview.fit_engine.baseline import eval_baseline_batch
    dataset = NexusDataset(vault, source)
    index = payload.get('index', 0)
    if not isinstance(index, int) or isinstance(index, bool):
        raise ValueError('Spectrum index must be an integer')
    block = dataset.read(index, index + 1)
    x, y = block.x, block.y
    spec = payload['spec']
    crop = spec.get('crop')
    if crop is not None:
        if len(crop) != 2 or not all(isinstance(v, (int, float)) and np.isfinite(v) for v in crop) or crop[0] >= crop[1]:
            raise ValueError('Crop must be a finite increasing range')
        mask = (x >= crop[0]) & (x <= crop[1])
        x, y = x[mask], y[:, mask]
    if len(x) < 3:
        raise ValueError('Select a range containing at least 3 channels')
    if not np.isfinite(y).all():
        raise ValueError('This spectrum contains invalid values in the selected range')
    baseline = spec.get('baseline') or {'mode': None}
    mode = baseline.get('mode')
    if mode not in (None, '', 'arpls', 'airpls', 'asls', 'modpoly'):
        raise ValueError('Unsupported preparation baseline method')
    coef = baseline.get('coef', 5)
    if not isinstance(coef, (int, float)) or not np.isfinite(coef) or not 0 <= coef <= 15:
        raise ValueError('Baseline log10 lambda must be between 0 and 15')
    order = baseline.get('order_max', 3)
    if not isinstance(order, int) or isinstance(order, bool) or not 0 <= order <= 12 or (mode == 'modpoly' and order >= len(x)):
        raise ValueError('Polynomial order must be an integer from 0 to 12 below the channel count')
    background = eval_baseline_batch(x, y, baseline)[0]
    if not np.isfinite(background).all():
        raise ValueError('Baseline produced invalid values')
    dataset.assert_unchanged()
    return dict(index=index, x=x.tolist(), raw=_numbers(y[0]), baseline=_numbers(background),
                corrected=_numbers(y[0] - background), mode=mode, saved=False,
                channels=len(x), original_channels=dataset.n_channels)
