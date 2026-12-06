import json
import socket
import subprocess
import time
import unittest
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'
CONFIG = {
    'verified': True,
    'contractId': 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    'sponsor': ACCOUNT,
    'assetId': 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
    'prize': '50000000',
    'entryStake': '5000000',
}


class CimaExpressLiveBrowserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        cls.base_url = f'http://127.0.0.1:{port}'
        cls.server = subprocess.Popen(
            [str(ROOT / 'node_modules/.bin/vite'), '--host', '127.0.0.1', '--port', str(port), '--strictPort', '--bypass-lock'],
            cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(100):
            try:
                with urlopen(cls.base_url, timeout=0.2):
                    break
            except OSError:
                if cls.server.poll() is not None:
                    raise RuntimeError('Vite dev server exited before browser tests started')
                time.sleep(0.1)
        else:
            cls.server.terminate()
            raise RuntimeError('Vite dev server did not start')
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-sandbox'])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.terminate()
        cls.server.wait(timeout=5)

    def open_app(self, state='open', fail_submit=False, pending_recovery=False, stale_pending=False, defer_submit=False):
        self.context = self.browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        initial_round = None if state == 'empty' else {
            'id': 1000000, 'catalog_id': 1, 'invited': ACCOUNT,
            'deadline': int(time.time()) + (-30 if state == 'expired' else 5 if state == 'soon' else 1800),
            'status': 'Open',
        }
        script = f'''window.__round = {json.dumps(initial_round)};
          window.__findOpenCalls = 0;
          window.__available = 0n; window.__calls = []; window.__failSubmit = {str(fail_submit).lower()}; window.__deferSubmit = {str(defer_submit).lower()};
          window.__pending = {str(pending_recovery).lower()} ? {{"hash":"recovery-hash","expiresAt":Date.now()+60000,"contractId":{json.dumps('contract-old' if stale_pending else CONFIG['contractId'])},"method":"approve","stale":{str(stale_pending).lower()}}} : null;
          window.__recoveryChecks = 0;
          window.__CIMA_TEST_DOUBLES__ = {{ config: {json.dumps(CONFIG)}, wallet: {{ connect: async () => ({{ address: {json.dumps(ACCOUNT)} }}) }},
          client: {{ round: async () => window.__round, findOpenRound: async () => {{ window.__findOpenCalls++; return window.__round && ['Open', 'Lost'].includes(window.__round.status) ? window.__round : null; }},
            balance: async () => ({{ available: window.__available, token_balance: window.__available }}),
            pending: () => window.__pending,
            checkPending: async () => {{ window.__recoveryChecks++; window.__pending = null; return {{ status: 'confirmed', hash: 'recovery-hash' }}; }},
            discardStalePending: () => ({{ status: 'discarded', hash: 'recovery-hash' }}),
            forgetStalePending: () => {{ window.__pending = null; return {{ status: 'forgotten', hash: 'recovery-hash' }}; }},
            send: async (action) => {{ window.__calls.push(action);
              if (action.type === 'openRound') {{ window.__round = {{ id: 1000000, catalog_id: action.catalogId, invited: action.invited, deadline: action.deadline, status: 'Open' }}; return {{ status: 'confirmed', hash: 'open-hash' }}; }}
              if (action.type === 'submit') {{ if (window.__deferSubmit) await new Promise(resolve => {{ window.__releaseSubmit = resolve; }}); if (window.__failSubmit) throw new Error('RPC rejected: unauthorized entry'); window.__round.status = action.position === 0 ? 'Won' : 'Lost'; window.__round.selected_route = action.position === 0 ? 1 : 4; return {{ status: 'confirmed', hash: 'tx-player-123' }}; }}
              return {{ status: 'confirmed', hash: `tx-${{action.type}}` }};
            }} }} }};
          Math.random = () => 0.5;'''
        self.context.add_init_script(script)
        self.page = self.context.new_page()
        self.page_errors = []
        self.page.on('pageerror', lambda error: self.page_errors.append(str(error)))
        self.page.goto(self.base_url, wait_until='networkidle')
        return self.page

    def connect(self):
        self.page.get_by_role('button', name='Conectar Varial Testnet').click()
        self.page.get_by_text('Conectada ·', exact=False).wait_for()

    def tearDown(self):
        self.context.close()

    def test_transparency_page_renders_injected_chain_data_without_network(self):
        self.context = self.browser.new_context(viewport={'width': 390, 'height': 844})
        requests = []
        self.context.route('https://**/*', lambda route: (requests.append(route.request.url), route.abort()))
        data = {
            'contractId': CONFIG['contractId'], 'network': 'Stellar Testnet', 'nativeBalance': '125000000',
            'available': '50000000', 'reserved': '50000000', 'pending': '0',
            'startLedger': 11001, 'latestLedger': 14000,
            'movements': [{'kind': 'entry in', 'amount': '5000000', 'ledger': 13999, 'roundId': 1000000,
                'href': 'https://stellar.expert/explorer/testnet/tx/' + 'a' * 64}],
        }
        config = {**CONFIG, 'networkPassphrase': 'Test SDF Network ; September 2015',
                  'rpcUrl': 'https://soroban-testnet.stellar.org'}
        self.context.add_init_script(f'window.__CIMA_TRANSPARENCY_DOUBLES__ = {{ config: {json.dumps(config)}, load: async () => ({json.dumps(data)}) }};')
        self.page = self.context.new_page()
        self.page_errors = []
        self.page.on('pageerror', lambda error: self.page_errors.append(str(error) + ' :: ' + str(error.stack)))
        self.page.goto(self.base_url + '/transparencia.html', wait_until='networkidle')
        self.page.wait_for_function("document.querySelector('#transparency-status').textContent !== 'Consultando Stellar Testnet…'")
        self.assertEqual(self.page.locator('#transparency-status').inner_text(), 'Datos leídos de Stellar Testnet.', self.page.locator('#transparency-error').inner_text() + ' / ' + repr(self.page_errors))
        self.assertIn(CONFIG['contractId'], self.page.locator('#contract-id').inner_text())
        self.assertEqual(self.page.locator('#native-balance').inner_text(), '12,5 XLM · 125000000 stroops')
        self.assertEqual(self.page.locator('#available-balance').inner_text(), '5 XLM · 50000000 stroops')
        self.assertEqual(self.page.locator('#reserved-balance').inner_text(), '5 XLM · 50000000 stroops')
        self.assertEqual(self.page.locator('#pending-balance').inner_text(), '0 XLM · 0 stroops')
        window = ' '.join(self.page.locator('#ledger-window').inner_text().split())
        self.assertIn('3 000 ledgers', window)
        self.assertIn('no es el historial completo', self.page.locator('#ledger-window').inner_text())
        self.assertEqual(self.page.locator('.movement-row').count(), 1)
        self.assertIn('0,5 XLM · 5000000 stroops', self.page.locator('.movement-row').inner_text())
        self.assertIn('Ronda 1000000', self.page.locator('.movement-row').inner_text())
        self.assertEqual(self.page.locator('.movement-row a').get_attribute('href'), data['movements'][0]['href'])
        self.assertEqual(requests, [])
        self.assertEqual(self.page.evaluate('document.documentElement.scrollWidth'), 390)
        self.assertEqual(self.page_errors, [])

    def test_connect_then_routes_costs_trails_and_no_signature_before_choice(self):
        self.open_app()
        connect_box = self.page.get_by_role('button', name='Conectar Varial Testnet').bounding_box()
        self.assertLess(connect_box['y'] + connect_box['height'], 844)
        self.connect()
        self.assertIn(ACCOUNT, self.page.locator('#varial').inner_text())
        self.assertEqual(self.page.locator('.option').count(), 3)
        self.assertIn('1 · 2 · 1 · 2 · 1 · 1', self.page.locator('.option').nth(0).inner_text())
        self.assertEqual(self.page.locator('#trails .trail').count(), 3)
        self.assertIn('Vence:', self.page.locator('#deadline').inner_text())
        self.assertEqual(self.page.locator('#route-hint').inner_text(), 'Elegí una ruta para la ronda 1000000.')
        self.assertEqual(self.page.evaluate('window.__calls.length'), 0)
        self.assertEqual(self.page.evaluate('document.documentElement.scrollWidth'), 390)
        wallet_box = self.page.locator('#varial').bounding_box()
        route_box = self.page.locator('.panel').bounding_box()
        map_box = self.page.locator('.map').bounding_box()
        self.assertLess(wallet_box['y'], route_box['y'])
        self.assertLess(route_box['y'], map_box['y'])
        self.assertEqual(wallet_box['width'], route_box['width'])

    def test_desktop_keeps_wallet_and_route_cards_in_the_same_right_column(self):
        self.open_app()
        self.page.set_viewport_size({'width': 1280, 'height': 900})
        self.page.reload(wait_until='networkidle')
        wallet = self.page.locator('#varial').bounding_box()
        routes = self.page.locator('.panel').bounding_box()
        map_box = self.page.locator('.map').bounding_box()
        self.assertEqual(wallet['width'], routes['width'])
        self.assertGreater(wallet['x'], map_box['x'])
        self.assertEqual(self.page.evaluate("document.querySelector('#varial').compareDocumentPosition(document.querySelector('#options')) & Node.DOCUMENT_POSITION_FOLLOWING"), 4)

    def test_win_dialog_content_focus_and_animation(self):
        self.open_app(); self.page.emulate_media(reduced_motion='no-preference'); self.connect()
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        dialog = self.page.get_by_role('dialog', name='¡Ganaste!')
        dialog.wait_for()
        self.assertIn('5 XLM', dialog.inner_text())
        self.assertIn('tx-player-123', dialog.inner_text())
        self.assertEqual(self.page.evaluate('document.activeElement.id'), 'result-primary')
        self.assertEqual(self.page.locator('#runner').get_attribute('cy'), '62')
        self.assertIn('visible', self.page.locator('#flag').get_attribute('class'))
        self.assertIn('celebrate', self.page.locator('.map').get_attribute('class'))
        self.page.get_by_role('button', name='Ver la ronda').click()
        self.assertFalse(self.page.locator('#result-dialog').evaluate('(dialog) => dialog.open'))
        self.page.wait_for_function("document.activeElement.id === 'route-title'")
        self.assertEqual(self.page.evaluate("window.__calls.filter(action => action.type === 'submit').length"), 1)

    def test_loss_dialog_only_closes_without_retry_and_keeps_animation(self):
        self.open_app(); self.connect()
        self.page.get_by_label('Pared Rocosa').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        dialog = self.page.get_by_role('dialog', name='Perdiste')
        dialog.wait_for()
        self.assertIn('Perdiste este intento', dialog.inner_text())
        self.assertIn('energía', dialog.inner_text())
        self.assertEqual(self.page.locator('#runner').get_attribute('cy'), '150')
        self.assertNotIn('celebrate', self.page.locator('.map').get_attribute('class'))
        self.assertFalse(dialog.get_by_role('button', name='Jugar otra vez').count())
        self.assertEqual(dialog.get_by_role('button').count(), 1)
        close = dialog.get_by_role('button', name='Cerrar')
        self.assertEqual(self.page.evaluate('document.activeElement.id'), 'result-primary')
        close.click()
        self.assertFalse(self.page.locator('#result-dialog').evaluate('(dialog) => dialog.open'))
        self.page.wait_for_function("document.activeElement === document.querySelector('#options input:checked')")
        self.assertEqual(self.page.evaluate("window.__calls.filter(action => action.type === 'submit').length"), 1)

    def test_no_result_dialog_while_submit_is_pending_and_escape_closes_after_confirmation(self):
        self.open_app(defer_submit=True); self.connect()
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_text('Confirmá una firma en Varial', exact=False).wait_for()
        self.assertFalse(self.page.evaluate("document.querySelector('#result-dialog')?.open ?? false"))
        self.page.evaluate('window.__releaseSubmit()')
        dialog = self.page.get_by_role('dialog', name='¡Ganaste!')
        dialog.wait_for()
        self.page.keyboard.press('Escape')
        self.assertFalse(self.page.locator('#result-dialog').evaluate('(dialog) => dialog.open'))
        self.page.wait_for_function("document.activeElement.id === 'route-title'")

    def test_no_open_round_is_one_plain_sentence(self):
        self.open_app('empty'); self.connect()
        self.assertEqual(self.page.locator('#status').inner_text(), 'Pedile al sponsor que prepare una ronda.')
        self.assertEqual(self.page.locator('#route-hint').inner_text(), 'Esperando que el sponsor prepare una ronda.')
        self.assertEqual(self.page.locator('.option').count(), 0)

    def test_expired_round_has_no_routes_or_offer(self):
        self.open_app('expired'); self.connect()
        self.assertEqual(self.page.locator('#status').inner_text(), 'La ronda venció.')
        self.assertEqual(self.page.locator('.option').count(), 0)
        self.assertFalse(self.page.get_by_role('button', name='Jugar otra vez').count())

    def test_open_round_disables_sponsor_button_with_round_label_on_connect(self):
        self.open_app(); self.connect()
        button = self.page.get_by_role('button', name='Ronda abierta · ID 1000000')
        self.assertTrue(button.is_disabled())
        self.assertIn('Podés seguir jugando esta ronda o esperar a que termine.', self.page.locator('#sponsor-status').inner_text())
        button.click(force=True)
        self.assertEqual(self.page.evaluate('window.__calls'), [])

    def test_no_open_round_leaves_sponsor_button_enabled(self):
        self.open_app('empty'); self.connect()
        self.assertTrue(self.page.get_by_role('button', name='Preparar la próxima ronda').is_enabled())

    def test_sponsor_button_reenables_after_win(self):
        self.open_app(); self.connect()
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_role('dialog', name='¡Ganaste!').wait_for()
        button = self.page.get_by_role('button', name='Preparar la próxima ronda')
        button.wait_for()
        self.assertTrue(button.is_enabled())

    def test_sponsor_button_reenables_after_expiry(self):
        self.open_app('soon'); self.connect()
        self.assertTrue(self.page.get_by_role('button', name='Ronda abierta · ID 1000000').is_disabled())
        button = self.page.get_by_role('button', name='Preparar la próxima ronda')
        button.wait_for(timeout=10000)
        self.assertTrue(button.is_enabled())

    def test_sponsor_single_action_bulk_funds_and_opens_a_drawn_round(self):
        self.open_app('empty'); self.connect()
        self.page.get_by_role('button', name='Preparar la próxima ronda').click()
        self.page.get_by_text('Ronda de catálogo 16 abierta', exact=False).wait_for()
        calls = self.page.evaluate('window.__calls')
        self.assertEqual([call['type'] for call in calls], ['approve', 'fund', 'openRound'])
        self.assertNotIn('amount', calls[0])
        self.assertNotIn('amount', calls[1])
        self.assertEqual(calls[2]['catalogId'], 16)
        self.assertEqual(calls[2]['invited'], ACCOUNT)
        self.assertIn(calls[2]['deadline'] - int(time.time()), (1799, 1800))
        self.assertIn('ID 1000000', self.page.locator('#sponsor-status').inner_text())
        self.assertIn('stellar.expert/explorer/testnet/contract/', self.page.locator('#sponsor-status a').get_attribute('href'))

    def test_sponsor_recovery_rechecks_the_stored_hash_without_resending(self):
        self.open_app('empty', pending_recovery=True); self.connect()
        self.page.get_by_text('Intento pendiente: recovery-hash').wait_for()
        self.page.get_by_role('button', name='Consultar el mismo hash').click()
        self.page.get_by_text('Transacción recovery-hash confirmada.').wait_for()
        self.assertEqual(self.page.evaluate('window.__recoveryChecks'), 1)
        self.assertEqual(self.page.evaluate('window.__calls'), [])

    def test_sponsor_can_forget_an_attempt_from_another_contract(self):
        self.open_app('empty', pending_recovery=True, stale_pending=True); self.connect()
        self.page.get_by_text('pertenece a otro contrato', exact=False).wait_for()
        self.assertFalse(self.page.get_by_role('button', name='Consultar el mismo hash').count())
        self.page.get_by_role('button', name='Olvidar intento anterior').click()
        self.page.get_by_text('Intento anterior recovery-hash olvidado', exact=False).wait_for()
        self.assertEqual(self.page.evaluate('window.__recoveryChecks'), 0)
        self.assertEqual(self.page.evaluate('window.__calls'), [])

    def test_rejected_action_surfaces_concrete_error(self):
        self.open_app(fail_submit=True); self.connect()
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_text('RPC rejected: unauthorized entry').wait_for()
        self.assertEqual(self.page.evaluate("window.__calls.filter(action => action.type === 'submit').length"), 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
