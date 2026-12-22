"""Restrict the science engine to the application running on this computer."""
from urllib.parse import urlsplit

from fastapi import HTTPException, Request

ALLOWED_ORIGINS = {
    'http://localhost:3000', 'http://127.0.0.1:3000',
    'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost',
}
LOCAL_HOSTS = {'localhost', '127.0.0.1', '::1'}


def require_local_app(request: Request):
    """Reject other websites, non-local clients and DNS-rebinding hosts.

    Browsers omit Origin on <img> requests, so GET falls back to Referer.
    A page can hide its Referer but cannot forge it.
    """
    if request.url.path == '/health':
        return
    origin = request.headers.get('origin')
    if origin is None and request.method == 'GET':
        referer = urlsplit(request.headers.get('referer', ''))
        origin = f'{referer.scheme}://{referer.netloc}'
    client = request.client.host if request.client else None
    if (origin not in ALLOWED_ORIGINS or request.url.hostname not in LOCAL_HOSTS
            or client not in {'127.0.0.1', '::1', 'testclient'}):
        raise HTTPException(403, 'The science engine only accepts requests from the local application')
