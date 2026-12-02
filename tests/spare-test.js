// Ersatzplan (1.2.0): standardmäßig aus, Vorlage anlegen, aktivieren, zurückwechseln, Backup, nicht während eines Trainings
const engine = require('playwright')[process.env.PW_ENGINE || 'chromium'];
const URL = process.env.TARGET_URL || 'http://127.0.0.1:8777/';
(async () => {
  const browser = await engine.launch({ headless: true });
  let fail = 0;
  const t = (ok, msg) => { if (!ok) fail++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); };
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, colorScheme: 'dark', serviceWorkers: 'block', locale: 'de-DE' });
  await ctx.route('https://raw.githubusercontent.com/**', r => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => { if (!/raw\.githubusercontent\.com.*access control/.test(e.message)) errors.push(e.message); });
  const okDialog = async () => { await page.locator('#dlg.show [data-dlg="1"]').waitFor(); await page.waitForTimeout(250); await page.locator('#dlg [data-dlg="1"]').click(); await page.waitForTimeout(500); };
  await page.goto(URL); await page.locator('#view').waitFor();
  await page.evaluate(async () => {
    S.plan = { days: [{ id: 'h1', name: 'Haupt Tag', weekdays: [0], exercises: [{ id: 'e1', name: 'Bankdrücken', sets: 3, repMin: 8, repMax: 10, reps: 8, weight: 40, rest: null, note: '', dbId: null, image: null, alts: [] }] }] };
    S.settings.setupDone = true; S.settings.seenVersion = '1.2.0'; await idb.set('state', S);
  });
  await page.reload(); await page.locator('#view').waitFor();
  await page.evaluate(() => selectTab('plan')); await page.waitForTimeout(300);

  t(await page.evaluate(() => S.spare === false), 'Ersatzplan ist standardmäßig aus');
  t(/Nicht aktiv/.test(await page.locator('#view').textContent()), 'Plan-Tab zeigt den Ersatzplan als „Nicht aktiv“');
  await page.locator('[data-act="spareTemplate"]').click(); await page.waitForTimeout(300);
  const tpl = await page.evaluate(() => ({ other: S.other.days.map(d => d.exercises.length), plan: S.plan.days.map(d => d.name), spare: S.spare }));
  t(tpl.other.length === 4 && tpl.other.every(n => n === 5) && tpl.plan.join() === 'Haupt Tag' && !tpl.spare, 'Vorlage: 4 Tage im Ersatzplan, Hauptplan unverändert, weiter aus');
  t(await page.evaluate(() => S.other.days.flatMap(d => d.exercises).every(e => e.weight === 0 && e.name && (e.dbId || e.muscles))), 'Vorlage: Übungen mit Name, Datenbank-Eintrag, Körpergewicht');

  // Aktivieren
  await page.locator('[data-act="spareToggle"]').click(); await okDialog();
  const on = await page.evaluate(() => ({ plan: S.plan.days.map(d => d.name), other: S.other.days.map(d => d.name), spare: S.spare }));
  t(on.spare && on.plan.length === 4 && on.other.join() === 'Haupt Tag', 'Aktivieren: Ersatzplan gilt, Hauptplan wartet');
  t(/Ersatzplan aktiv/.test(await page.locator('#view').textContent()), 'Plan-Tab zeigt „Ersatzplan aktiv“');

  await page.evaluate(() => selectTab('home')); await page.waitForTimeout(300);
  t(/Ersatzplan aktiv/.test(await page.locator('#view').textContent()), 'Home zeigt den Hinweis „Ersatzplan aktiv“');
  await page.evaluate(() => selectTab('plan')); await page.waitForTimeout(200);

  // Backup-Rundlauf
  const rt = await page.evaluate(() => { const c = cleanState(JSON.parse(JSON.stringify(S))); return { spare: c.spare, plan: c.plan.days.length, other: c.other.days.length }; });
  t(rt.spare && rt.plan === 4 && rt.other === 1, 'Backup/Neustart behält Ersatzplan und Hauptplan');
  await page.evaluate(() => flush());
  await page.reload(); await page.locator('#view').waitFor();
  await page.waitForFunction(() => S.plan.days.length > 1, null, { timeout: 5000 }).catch(() => {}); // Zustand lädt nach dem Start aus IndexedDB
  t(await page.evaluate(() => S.spare === true && S.plan.days.length === 4 && S.other.days.length === 1), 'Nach Neuladen weiterhin Ersatzplan aktiv');

  // Backup aus der Zeit vor 1.2.0 (ohne Ersatzplan): Hauptplan bleibt, Ersatzplan leer und aus
  const old = await page.evaluate(() => { const c = cleanState({ v: 1, plan: { days: [{ id: 'x', name: 'Alt', weekdays: [], exercises: [] }] } }); return { plan: c.plan.days.length, other: c.other.days.length, spare: c.spare }; });
  t(old.plan === 1 && old.other === 0 && old.spare === false, 'Altes Backup ohne Ersatzplan: Hauptplan bleibt, Ersatzplan leer und aus');

  // Training läuft: kein Wechsel
  await page.evaluate(() => { startWorkout(S.plan.days[0].id); selectTab('plan'); }); await page.waitForTimeout(300);
  await page.evaluate(() => actions.spareToggle()); await page.waitForTimeout(300);
  t(await page.evaluate(() => S.spare === true), 'Während eines Trainings kein Wechsel');
  await page.evaluate(() => { S.active = null; save(); selectTab('plan'); }); await page.waitForTimeout(300);

  // Zurück
  await page.locator('[data-act="spareToggle"]').click(); await page.waitForTimeout(500);
  const back = await page.evaluate(() => ({ plan: S.plan.days.map(d => d.name), spare: S.spare, other: S.other.days.length }));
  t(!back.spare && back.plan.join() === 'Haupt Tag' && back.other === 4, 'Zurück zum Hauptplan ohne Verlust');
  t(errors.length === 0, `Keine JS-Fehler${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
