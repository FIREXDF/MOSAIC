const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const repoRoot = path.join(__dirname, '..');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'reslot-names-data-'));
const loadModule = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') {
    return {
      app: {
        getAppPath: () => repoRoot,
        getPath: () => userData,
        isPackaged: false,
        getVersion: () => 'dev',
      },
    };
  }
  return loadModule.call(this, request, ...rest);
};

const { SlotChanger } = require('../out/main/mod-utils/slot-changer');
const { ModScanner } = require('../out/main/mod-utils/mod-scanner');

const PRCXML = 'ui/param/database/ui_chara_db.prcxml';
const MSG = 'ui/message/msg_name.xmsbt';

function buildMod(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reslot-names-'));
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

function prcxml(structs) {
  const rows = [];
  for (let index = 0; index <= 120; index++) {
    rows.push(
      structs[index]
        ? `<struct index="${index}">${structs[index]}</struct>`
        : `<hash40 index="${index}">dummy</hash40>`,
    );
  }
  return `<?xml version="1.0" encoding="utf-8"?>\n<struct>\n<list hash="db_root">\n${rows.join('\n')}\n</list>\n</struct>`;
}

function msg(entries) {
  const body = Object.entries(entries)
    .map(
      ([label, text]) =>
        `\t<entry label="${label}">\n\t\t<text>${text}</text>\n\t</entry>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<xmsbt>\n${body}\n</xmsbt>`;
}

function read(modPath, file) {
  const full = path.join(modPath, file);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
}

function fighterStruct(content, index) {
  return content.match(
    new RegExp(`<struct index="${index}">([\\s\\S]*?)</struct>`),
  )?.[1];
}

async function reslot(modPath, moves) {
  const scan = await ModScanner.scanModFiles(modPath);
  const assignments = new Map(
    Object.entries(moves).map(([fighter, slots]) => [
      fighter,
      new Map(Object.entries(slots)),
    ]),
  );
  await SlotChanger.applySlotChanges(
    modPath,
    scan.pathData,
    assignments,
    new Map(),
  );
}

const model = 'fighter/mario/model/body/%s/model.numdlb';

const named = '<byte hash="color_num">9</byte><byte hash="n08_index">16</byte>';

function sharedNameCase(title, fighters, uiName, index, label) {
  const files = {
    [`ui/replace/chara/chara_1/chara_1_${uiName}_08.bntx`]: '',
    [PRCXML]: prcxml({ [index]: named }),
    [MSG]: msg({ [`nam_chr1_16_${label}`]: 'Dark' }),
  };
  const moves = {
    [uiName.replace(/^e(?=(flame|light)_)/, '')]: { c08: 'c10' },
  };
  for (const fighter of fighters) {
    files[`fighter/${fighter}/model/body/c08/model.numdlb`] = '';
    moves[fighter] = { c08: 'c10' };
  }
  return [
    title,
    files,
    moves,
    (modPath) => {
      assert.ok(
        fighterStruct(read(modPath, PRCXML), index).includes(
          '<byte hash="n10_index">18</byte>',
        ),
      );
      const names = read(modPath, MSG);
      assert.deepStrictEqual(names.match(/nam_chr1_\w+/g), [
        `nam_chr1_18_${label}`,
      ]);
      assert.ok(names.includes('<text>Dark</text>'));
    },
  ];
}

function declaredUtf16Case(declaration) {
  const declare = (xml) => xml.replace('utf-8', declaration);
  return [
    `a UTF-8 prcxml declaring ${declaration} stays UTF-8`,
    {
      [model.replace('%s', 'c08')]: '',
      [PRCXML]: declare(prcxml({ 1: named })),
      [MSG]: declare(msg({ nam_chr1_16_mario: 'Dark Mario' })),
    },
    { mario: { c08: 'c10' } },
    (modPath) => {
      const db = read(modPath, PRCXML);
      assert.ok(db.startsWith('<?xml version="1.0" encoding="utf-8"?>'));
      assert.ok(fighterStruct(db, 1).includes('"n10_index">18<'));
      const names = fs.readFileSync(path.join(modPath, MSG), 'utf16le');
      assert.ok(/nam_chr1_18_mario">\s*<text>Dark Mario</.test(names));
    },
  ];
}

const cases = [
  declaredUtf16Case('UTF-16'),
  declaredUtf16Case('utf-16'),
  [
    'a prcxml saved as real UTF-16 is written back as UTF-8',
    {
      [model.replace('%s', 'c08')]: '',
      [PRCXML]: Buffer.from(
        `\ufeff${prcxml({ 1: named }).replace('utf-8', 'utf-16')}`,
        'utf16le',
      ),
      [MSG]: msg({ nam_chr1_16_mario: 'Dark Mario' }),
    },
    { mario: { c08: 'c08' } },
    (modPath) => {
      const db = read(modPath, PRCXML);
      assert.ok(db.startsWith('<?xml version="1.0" encoding="utf-8"?>'));
      assert.ok(fighterStruct(db, 1).includes('"n08_index">16<'));
    },
  ],
  sharedNameCase(
    'Ice Climbers keep a name without announcer',
    ['popo', 'nana'],
    'ice_climber',
    17,
    'ice_climber',
  ),
  sharedNameCase(
    'Pyra keeps a name without announcer',
    ['eflame'],
    'eflame_first',
    115,
    'eflame_first',
  ),
  sharedNameCase(
    'Mythra keeps a name without announcer',
    ['elight'],
    'elight_first',
    116,
    'elight_first',
  ),
  [
    'names, announcer and unrelated data follow a c08 -> c10 move',
    {
      [model.replace('%s', 'c00')]: '',
      [model.replace('%s', 'c08')]: '',
      [PRCXML]: prcxml({
        1: '<hash40 hash="characall_label_c00">vc_author_default</hash40><byte hash="color_num">9</byte><byte hash="n08_index">16</byte><hash40 hash="characall_label_c16">vc_dark_mario</hash40>',
        20: '<byte hash="color_num">10</byte>',
      }),
      [MSG]: msg({
        nam_chr1_16_mario: 'Dark Mario',
        nam_chr2_16_mario: 'DARK MARIO',
        nam_chr1_08_mariod: 'Other Mod',
      }),
    },
    { mario: { c00: 'c00', c08: 'c10' } },
    (modPath) => {
      const db = read(modPath, PRCXML);
      const mario = fighterStruct(db, 1);
      assert.ok(mario.includes('characall_label_c00">vc_author_default'));
      assert.ok(mario.includes('<byte hash="color_num">11</byte>'));
      assert.ok(mario.includes('<byte hash="n10_index">18</byte>'));
      assert.ok(mario.includes('characall_label_c18">vc_dark_mario'));
      assert.ok(!mario.includes('n08_index'));
      assert.ok(!mario.includes('characall_label_c16'));
      assert.strictEqual(
        fighterStruct(db, 20),
        '<byte hash="color_num">10</byte>',
      );

      const names = read(modPath, MSG);
      assert.ok(/nam_chr1_18_mario">\s*<text>Dark Mario</.test(names));
      assert.ok(/nam_chr2_18_mario">\s*<text>DARK MARIO</.test(names));
      assert.ok(!names.includes('_16_mario'));
      assert.ok(names.includes('nam_chr1_08_mariod'));
    },
  ],
  [
    'a named c08 moved to c03 keeps its name',
    {
      [model.replace('%s', 'c08')]: '',
      [PRCXML]: prcxml({
        1: '<byte hash="color_num">9</byte><byte hash="n08_index">16</byte>',
      }),
      [MSG]: msg({ nam_chr1_16_mario: 'Dark Mario' }),
    },
    { mario: { c08: 'c03' } },
    (modPath) => {
      const mario = fighterStruct(read(modPath, PRCXML), 1);
      assert.ok(!mario.includes('color_num'));
      assert.ok(mario.includes('<byte hash="n03_index">11</byte>'));
      assert.ok(
        /nam_chr1_11_mario">\s*<text>Dark Mario</.test(read(modPath, MSG)),
      );
    },
  ],
  [
    'a slot without names gets index 0 next to a named one',
    {
      [model.replace('%s', 'c08')]: '',
      [model.replace('%s', 'c09')]: '',
      [PRCXML]: prcxml({
        1: '<byte hash="color_num">10</byte><byte hash="n08_index">16</byte><byte hash="n09_index">0</byte>',
      }),
      [MSG]: msg({ nam_chr1_16_mario: 'Dark Mario' }),
    },
    { mario: { c08: 'c08', c09: 'c09' } },
    (modPath) => {
      const mario = fighterStruct(read(modPath, PRCXML), 1);
      assert.ok(mario.includes('<byte hash="n08_index">16</byte>'));
      assert.ok(mario.includes('<byte hash="n09_index">0</byte>'));
      assert.ok(!read(modPath, MSG).includes('_17_mario'));
    },
  ],
  [
    'files that only held the moved slot are removed',
    {
      [model.replace('%s', 'c08')]: '',
      [PRCXML]: prcxml({
        1: '<byte hash="color_num">9</byte><byte hash="n08_index">0</byte>',
      }),
    },
    { mario: { c08: 'c03' } },
    (modPath) => {
      assert.strictEqual(read(modPath, PRCXML), null);
      assert.strictEqual(read(modPath, MSG), null);
    },
  ],
];

(async () => {
  let failed = 0;
  for (const [name, files, moves, check] of cases) {
    const modPath = buildMod(files);
    try {
      await reslot(modPath, moves);
      check(modPath);
      console.log(`ok   ${name}`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${name}\n${error.stack}`);
    } finally {
      fs.rmSync(modPath, { recursive: true, force: true });
    }
  }
  fs.rmSync(userData, { recursive: true, force: true });
  console.log(`${cases.length - failed}/${cases.length} passed`);
  process.exitCode = failed ? 1 : 0;
})();
