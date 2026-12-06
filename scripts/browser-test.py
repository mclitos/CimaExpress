import socket
import subprocess
import time
import unittest
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class CimaExpressBrowserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        cls.base_url = f'http://127.0.0.1:{port}'
        cls.server = subprocess.Popen(
            [str(ROOT / 'node_modules/.bin/vite'), '--host', '127.0.0.1', '--port', str(port), '--strictPort'],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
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
        cls.browser = cls.playwright.chromium.launch(
            executable_path='/usr/bin/google-chrome',
            headless=True,
            args=['--no-sandbox'],
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.terminate()
        cls.server.wait(timeout=5)

    def setUp(self):
        self.context = self.browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        self.context.add_init_script('Math.random = () => 0')
        self.page = self.context.new_page()
        errors = []
        self.page.on('pageerror', lambda error: errors.append(str(error)))
        self.page.goto(self.base_url, wait_until='networkidle')
        self.assertEqual(errors, [])

    def tearDown(self):
        self.context.close()

    def test_desktop_layout_routes_and_no_answer_or_totals_before_submit(self):
        self.assertEqual(self.page.locator('.option').count(), 3)
        self.assertIn('Cresta Norte', self.page.locator('.option').nth(0).inner_text())
        self.assertIn('1 · 2 · 1 · 2 · 1 · 1', self.page.locator('.option').nth(0).inner_text())
        self.assertNotIn('8 movimientos · 5 de energía', self.page.locator('#status').inner_text())
        self.assertLess(self.page.locator('.map').bounding_box()['x'], self.page.locator('.panel').bounding_box()['x'])

    def test_non_default_round_is_drawn_persisted_before_play_and_restored_after_result(self):
        self.context.close()
        self.context = self.browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
        self.context.add_init_script('Math.random = () => 1 / 30')
        self.page = self.context.new_page()
        self.page.goto(self.base_url, wait_until='networkidle')
        self.assertEqual(self.page.locator('#mast-round').inner_text(), '02')
        self.assertEqual(self.page.locator('#map-round').inner_text(), '02')
        self.assertEqual(self.page.locator('#panel-round').inner_text(), '02')
        self.assertEqual(self.page.evaluate("JSON.parse(localStorage.getItem('cimaexpress:round'))"), {'roundId': '02'})
        routes = [self.page.locator('.option').nth(i).inner_text() for i in range(3)]
        self.assertIn('Pared Rocosa', routes[0])
        self.assertIn('Sendero del Bosque', routes[1])
        self.assertIn('Vuelta del Valle', routes[2])
        geometry = self.page.locator('#trails .trail').evaluate_all('elements => elements.map(path => path.getAttribute("points").split(" "))')
        self.assertEqual([len(points) for points in geometry], [5, 8, 9])
        self.assertEqual(len({tuple(points) for points in geometry}), 3)
        self.assertTrue(all(set(path[1:-1]).isdisjoint(set(other[1:-1]))
                            for index, path in enumerate(geometry)
                            for other in geometry[index + 1:]))
        self.assertNotIn('7 movimientos · 6 de energía', self.page.locator('#status').inner_text())
        self.page.reload(wait_until='networkidle')
        self.assertEqual(self.page.locator('#mast-round').inner_text(), '02')
        self.page.get_by_label('Sendero del Bosque').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_role('heading', name='¡Ganaste!').wait_for()
        self.assertEqual(self.page.evaluate("JSON.parse(localStorage.getItem('cimaexpress:round'))"), {
            'roundId': '02', 'routeId': 'B', 'outcome': 'win',
        })
        self.page.reload(wait_until='networkidle')
        self.assertEqual(self.page.locator('#dialog-round').inner_text(), '02')
        self.assertTrue(self.page.locator('input[value="B"]').is_checked())
        self.assertIn('7 movimientos · 6 de energía', self.page.locator('#status').inner_text())

    def test_sky_has_no_grid_and_respects_reduced_motion(self):
        self.page.emulate_media(reduced_motion='no-preference')
        self.page.reload(wait_until='domcontentloaded')
        sky = self.page.get_by_role('img', name='Mapa ilustrado del Chirripó', exact=False)
        self.assertEqual(sky.locator('#grid, [fill="url(#grid)"]').count(), 0)
        effects = sky.locator('.sky-ambient')
        self.assertEqual(effects.count(), 3)
        for effect in effects.all():
            start, end = effect.evaluate('''element => {
              const motion = element.getAnimations()[0];
              motion.pause();
              const timing = motion.effect.getTiming();
              motion.currentTime = timing.delay + timing.duration * .2;
              const start = getComputedStyle(element).transform;
              motion.currentTime = timing.delay + timing.duration * .65;
              return [start, getComputedStyle(element).transform];
            }''')
            self.assertNotEqual(start, end)
        self.page.emulate_media(reduced_motion='reduce')
        self.assertEqual(effects.evaluate_all('elements => elements.flatMap(e => e.getAnimations()).length'), 0)

    def test_sky_loops_through_route_selection_and_verification(self):
        self.page.emulate_media(reduced_motion='no-preference')
        effects = self.page.locator('.sky-ambient')
        self.assertTrue(effects.evaluate_all('''elements => elements.length === 3 && elements.every(e => {
          const [animation] = e.getAnimations();
          return animation?.effect.getTiming().iterations === Infinity;
        })'''))
        pause = self.page.get_by_role('checkbox', name='Pausar animaciones del cielo')
        pause.focus()
        pause.press('Space')
        self.assertTrue(pause.is_checked())
        self.assertTrue(effects.evaluate_all("elements => elements.every(e => e.getAnimations()[0].playState === 'paused')"))
        pause.press('Space')
        self.assertFalse(pause.is_checked())
        self.page.get_by_label('Cresta Norte').check()
        self.assertTrue(effects.evaluate_all("elements => elements.every(e => e.getAnimations()[0].playState === 'running')"))
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_text('Verificando jugada simulada…').wait_for()
        self.assertTrue(effects.evaluate_all("elements => elements.every(e => e.getAnimations()[0].playState === 'running')"))

    def test_mobile_layout_has_no_horizontal_overflow_and_controls_fit(self):
        self.page.set_viewport_size({'width': 390, 'height': 844})
        self.page.reload(wait_until='networkidle')
        self.assertEqual(self.page.evaluate('document.documentElement.scrollWidth'), 390)
        self.assertEqual(self.page.locator('.board').evaluate("e => getComputedStyle(e).gridTemplateColumns.split(' ').length"), 1)
        self.assertGreaterEqual(self.page.locator('.panel .primary').bounding_box()['height'], 44)
        self.assertLess(self.page.locator('.map').bounding_box()['y'], self.page.locator('.panel').bounding_box()['y'])

    def test_winning_attempt_survives_reload_until_explicit_reset(self):
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_role('heading', name='¡Ganaste!').wait_for()
        self.assertIn('10 USDC simulados', self.page.locator('#result-summary').inner_text())
        self.assertIn('No se movieron fondos', self.page.locator('#result-summary').inner_text())
        self.page.reload(wait_until='networkidle')
        self.assertTrue(self.page.locator('input[value="A"]').is_disabled())
        self.assertIn('6 movimientos · 8 de energía', self.page.locator('#status').inner_text())
        self.page.get_by_role('button', name='Reiniciar demo').click()
        self.assertFalse(self.page.locator('input[value="A"]').is_disabled())
        self.assertEqual(self.page.locator('#status').inner_text(), '')

    def test_reload_during_verification_does_not_restore_attempt(self):
        self.page.get_by_label('Pared Rocosa').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_text('Verificando jugada simulada…').wait_for()
        self.page.reload(wait_until='networkidle')
        radio = self.page.locator('input[value="B"]')
        self.assertTrue(radio.is_checked())
        self.assertTrue(radio.is_disabled())
        self.assertTrue(self.page.get_by_role('button', name='Confirmar ruta').is_disabled())
        self.assertIn('4 movimientos · 9 de energía', self.page.locator('#status').inner_text())

    def test_keyboard_can_choose_and_submit_with_focus_in_result_dialog(self):
        radio = self.page.locator('input[value="A"]')
        radio.focus()
        self.page.keyboard.press('Space')
        self.page.keyboard.press('Tab')
        self.page.keyboard.press('Enter')
        self.page.get_by_role('heading', name='¡Ganaste!').wait_for()
        self.assertEqual(self.page.evaluate('document.activeElement.id'), 'result-action')
        self.assertTrue(self.page.locator('#result-dialog').evaluate('dialog => dialog.open'))

    def test_loss_stops_at_failed_resource_and_retry_resets_demo(self):
        self.page.get_by_label('Pared Rocosa').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_role('heading', name='Perdiste').wait_for()
        self.assertIn('energía', self.page.locator('#result-summary').inner_text())
        self.assertIn('9 de energía', self.page.locator('#status').inner_text())
        self.page.get_by_role('button', name='Intentar de nuevo').click()
        self.assertFalse(self.page.locator('input[value="B"]').is_disabled())

    def test_varial_connection_is_separate_and_mock_game_remains_simulated(self):
        self.assertIn('stellar testnet', self.page.locator('#varial').inner_text().lower())
        self.assertIn('no se mueven fondos', self.page.locator('#varial [role="status"]').inner_text())
        self.page.get_by_role('button', name='Conectar Varial Testnet').click()
        self.page.wait_for_function("document.querySelector('#varial [role=status]').textContent !== 'Verificando Varial y la red…'")
        self.assertIn('Varial', self.page.locator('#varial [role="status"]').inner_text())
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_role('heading', name='¡Ganaste!').wait_for()
        self.assertIn('simulados', self.page.locator('#result-summary').inner_text())
        self.assertIn('No se movieron fondos', self.page.locator('#result-summary').inner_text())
        self.assertTrue(self.page.locator('#varial [role="status"]').inner_text())

    def test_storage_denial_keeps_demo_usable_and_explains_session_limit(self):
        self.context.close()
        self.context = self.browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        self.context.add_init_script('Math.random = () => 0')
        self.context.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked') } })")
        self.page = self.context.new_page()
        self.page.goto(self.base_url, wait_until='networkidle')
        self.page.get_by_label('Cresta Norte').check()
        self.page.get_by_role('button', name='Confirmar ruta').click()
        self.page.get_by_role('heading', name='¡Ganaste!').wait_for()
        self.assertIn('solo se conserva en esta pestaña', self.page.locator('#status').inner_text())
        self.assertIn('No se movieron fondos', self.page.locator('#result-summary').inner_text())


if __name__ == '__main__':
    unittest.main(verbosity=2)
