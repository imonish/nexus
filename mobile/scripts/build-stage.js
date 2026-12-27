/**
 * Packs the lion page (stage/) into one offline file: assets/lion/stage.html.
 *
 * One file, because a page opened from the phone's storage may not fetch its
 * neighbours. Run `npm run build:stage` after changing anything in stage/;
 * a test fails if the packed file is out of date.
 */
const fs = require('node:fs');
const path = require('node:path');

const SOURCE = path.join(__dirname, '..', 'stage');
const TARGET = path.join(__dirname, '..', 'assets', 'lion', 'stage.html');

function buildStage() {
  const text = (name) => fs.readFileSync(path.join(SOURCE, name), 'utf8').replace(/\r\n/g, '\n');
  const base64 = (name) => fs.readFileSync(path.join(SOURCE, name)).toString('base64');
  const parts = {
    font: base64('hg-400.woff2'),
    meta: text('meta.json').trim(),
    lion: base64('lion.webp'),
    stage: text('stage.js'),
    bridge: text('bridge.js'),
  };
  // A function, because "$&" inside the code would mean something to replace().
  return text('index.html').replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in parts)) throw new Error(`stage/index.html asks for an unknown part: ${name}`);
    return parts[name];
  });
}

module.exports = { buildStage, TARGET };

if (require.main === module) {
  fs.writeFileSync(TARGET, buildStage());
  console.log(`Wrote ${path.relative(process.cwd(), TARGET)}`);
}
