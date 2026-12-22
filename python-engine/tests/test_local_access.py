"""The engine must ignore other websites and never leave the selected vault."""
from pathlib import Path
import sys
import tempfile
import unittest

import h5py
import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from main import app

APP = {'Origin': 'http://localhost:3000'}
EVIL = {'Origin': 'https://evil.example'}


class LocalAccessTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.vault = Path(self.temp.name) / 'vault'
        self.vault.mkdir()
        self.outside = Path(self.temp.name) / 'outside.txt'
        self.outside.write_text('private')
        with h5py.File(self.vault / 'map.h5', 'w') as file:
            file['spectrum/wavenumbers'] = np.linspace(1000, 3000, 50)
            file['spectrum/intensities'] = np.random.default_rng(0).random((4, 50))
        (self.vault / 'photo.png').write_bytes(b'image')
        self.client = TestClient(app, base_url='http://127.0.0.1:8888')
        self.body = {'vault_root': str(self.vault), 'h5_relative_path': 'map.h5'}

    def image(self, path, headers):
        return self.client.get('/api/vault-file', params={'path': path, 'vault_root': str(self.vault)}, headers=headers)

    def test_every_route_rejects_other_origins(self):
        for route in app.routes:
            path = getattr(route, 'path', '')
            if not path.startswith('/api/'):
                continue
            for method in route.methods - {'HEAD', 'OPTIONS'}:
                for headers in (EVIL, {}, {'Referer': 'https://evil.example/'}):
                    with self.subTest(path=path, headers=headers):
                        self.assertEqual(self.client.request(method, path, headers=headers).status_code, 403)

    def test_preflight_and_rebinding(self):
        ask = {'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'}
        self.assertNotIn('access-control-allow-origin', self.client.options('/api/map/delete', headers={**EVIL, **ask}).headers)
        allowed = self.client.options('/api/map/delete', headers={**APP, **ask})
        self.assertEqual(allowed.headers['access-control-allow-origin'], APP['Origin'])
        self.assertEqual(self.client.get('/api/vault-files', params={'vault_root': str(self.vault)},
                                         headers={**APP, 'Host': 'evil.example:8888'}).status_code, 403)
        self.assertEqual(self.client.get('/health').status_code, 200)

    def test_images_load_from_the_app(self):
        self.assertEqual(self.image('photo.png', {'Referer': 'http://localhost:3000/'}).content, b'image')
        self.assertEqual(self.image(str(self.vault / 'photo.png'), APP).content, b'image')

    def test_paths_stay_inside_the_vault(self):
        for path in ('../outside.txt', str(self.outside)):
            self.assertEqual(self.image(path, APP).status_code, 422)
            reply = self.client.post('/api/map/delete', json={**self.body, 'h5_relative_path': path}, headers=APP)
            self.assertFalse(reply.json().get('success', False))
        self.assertTrue(self.outside.exists())

    def test_normal_operations_still_work(self):
        def post(path, **extra):
            reply = self.client.post(path, json={**self.body, **extra}, headers=APP)
            self.assertEqual(reply.status_code, 200, reply.text)
            self.assertTrue(reply.json()['success'], reply.text)
            return reply.json()
        listed = self.client.get('/api/vault-files', params={'vault_root': str(self.vault)}, headers=APP).json()
        self.assertEqual([item['h5_relative_path'] for item in listed['files']], ['map.h5'])
        self.assertTrue(self.client.get('/api/vault-logbooks', params={'vault_root': str(self.vault)}, headers=APP).json()['success'])
        post('/api/map/heatmap')
        post('/api/map/spectrum', spectrum_index=1)
        post('/api/map/representative-spectrum')
        made = post('/api/pipeline/apply', steps=[{'type': 'normalize', 'params': {'method': 'snv'}}])['file']['h5_relative_path']
        self.assertTrue((self.vault / made).is_file())
        grouped = post('/api/map/group', h5_relative_paths=['map.h5', made], group_name='../../escape')
        self.assertEqual(grouped['file']['h5_relative_path'], 'escape.h5')
        saved = post('/api/rgi/save-results', session_data={'run': 1})['file_details']['h5_relative_path']
        self.assertEqual(post('/api/rgi/load-results', h5_relative_path=saved)['session_data'], {'run': 1})
        post('/api/rgi2/save-results', session_data={'run': 1})
        post('/api/map/delete', h5_relative_path=made)
        self.assertFalse((self.vault / made).exists())


if __name__ == '__main__':
    unittest.main()
