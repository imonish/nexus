import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

// Hooks whose data still comes from the demo hub. Remove one when its feature goes live.
const DEMO_HOOKS = /\buse(Basket|Checkins|Routines|AuditLog|AuditLogPages|WeeklyReport)\(/;
const LABEL = /demoFeature=|<DemoDataNote /;

const APP = join(__dirname, '..', 'app');
const screens = readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => ({ file, source: readFileSync(join(APP, file), 'utf8') }))
  .filter(({ source }) => DEMO_HOOKS.test(source));

describe('demo data', () => {
  it('is found on the screens we know about', () => {
    expect(screens.length).toBeGreaterThanOrEqual(5);
  });

  it.each(screens)('is labelled on $file', ({ source }) => {
    expect(source).toMatch(LABEL);
  });
});
