const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { analyzeArchive } = require('../out/main/mod-utils/archive-layout');

function build(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-layout-'));
  for (const file of files) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '');
  }
  return root;
}

function summary(files) {
  const root = build(files);
  const layout = analyzeArchive(root, 'Archive');
  fs.rmSync(root, { recursive: true, force: true });
  return {
    items: layout.items.map((item) => ({
      kind: item.kind,
      name: item.name,
      group: item.group.join('/'),
      options: item.options.map((o) => o.name),
      extra: item.extraFiles.map((f) => path.basename(f)),
    })),
    ignored: layout.ignoredFiles,
    unplaced: layout.unplaced,
  };
}

const cases = [
  [
    'fighter at root uses the archive name',
    ['fighter/mario/model/body/c00/model.numdlb', 'preview.webp'],
    {
      items: [
        { kind: 'mod', name: 'Archive', group: '', options: [], extra: [] },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'wrapper folders are skipped and keep their readme',
    ['Cool Mario/Cool Mario/fighter/mario/a.nutexb', 'Cool Mario/readme.txt'],
    {
      items: [
        {
          kind: 'mod',
          name: 'Cool Mario',
          group: '',
          options: [],
          extra: ['readme.txt'],
        },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'mods/fighter is never named mods',
    ['mods/fighter/mario/a.nutexb'],
    {
      items: [
        { kind: 'mod', name: 'Archive', group: '', options: [], extra: [] },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'several mod folders at the root',
    ['Mario mod 1/fighter/mario/a', 'Mario mod 2/fighter/mario/b', 'info.toml'],
    {
      items: [
        {
          kind: 'mod',
          name: 'Mario mod 1',
          group: '',
          options: [],
          extra: ['info.toml'],
        },
        {
          kind: 'mod',
          name: 'Mario mod 2',
          group: '',
          options: [],
          extra: ['info.toml'],
        },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'unrecognized folders are listed, not dropped',
    ['Skin/ui/replace/a.bntx', 'Extras/wallpaper.png', 'video.mp4'],
    {
      items: [
        { kind: 'unknown', name: 'Extras', group: '', options: [], extra: [] },
        { kind: 'mod', name: 'Skin', group: '', options: [], extra: [] },
      ],
      ignored: ['video.mp4'],
      unplaced: [],
    },
  ],
  [
    'nested packs are grouped',
    [
      'Pack/Mario/fighter/mario/a',
      'Pack/Luigi/fighter/luigi/a',
      'Other/fighter/fox/a',
    ],
    {
      items: [
        { kind: 'mod', name: 'Other', group: '', options: [], extra: [] },
        { kind: 'mod', name: 'Luigi', group: 'Pack', options: [], extra: [] },
        { kind: 'mod', name: 'Mario', group: 'Pack', options: [], extra: [] },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'hidden options become variants',
    ['Skin/fighter/mario/a', 'Skin/Option B/fighter/mario/a'],
    {
      items: [
        {
          kind: 'mod',
          name: 'Skin',
          group: '',
          options: ['Option B'],
          extra: [],
        },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'atmosphere next to ultimate/mods goes to the SD root',
    [
      'ultimate/mods/Skin/fighter/mario/a',
      'atmosphere/contents/01006A800016E000/romfs/skyline/plugins/libx.nro',
      'ultimate/arcropolis/config.toml',
    ],
    {
      items: [
        { kind: 'mod', name: 'Skin', group: '', options: [], extra: [] },
        { kind: 'sd', name: 'atmosphere', group: '', options: [], extra: [] },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'several packages each with their own ultimate/mods',
    [
      'Sonic/ultimate/mods/Sonic (Battle Mode)/fighter/sonic/a',
      'Sonic/ultimate/mods/Sonic (Modern Mode)/fighter/sonic/a',
      'Sonic Extras/ultimate/mods/Voices (A)/sound/bank/a',
      'Sonic Extras/ultimate/mods/Voices (B)/sound/bank/a',
      'Sonic [SL2]/ultimate/mods/SL2/fighter/sonic/a',
    ],
    {
      items: [
        {
          kind: 'mod',
          name: 'Sonic (Battle Mode)',
          group: 'Sonic',
          options: [],
          extra: [],
        },
        {
          kind: 'mod',
          name: 'Sonic (Modern Mode)',
          group: 'Sonic',
          options: [],
          extra: [],
        },
        {
          kind: 'mod',
          name: 'Voices (A)',
          group: 'Sonic Extras',
          options: [],
          extra: [],
        },
        {
          kind: 'mod',
          name: 'Voices (B)',
          group: 'Sonic Extras',
          options: [],
          extra: [],
        },
        {
          kind: 'mod',
          name: 'SL2',
          group: 'Sonic [SL2]',
          options: [],
          extra: [],
        },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
  [
    'only loose files is one unrecognized item',
    ['sound.nus3audio'],
    {
      items: [
        { kind: 'unknown', name: 'Archive', group: '', options: [], extra: [] },
      ],
      ignored: [],
      unplaced: [],
    },
  ],
];

const sortItems = (s) => ({
  ...s,
  items: [...s.items].sort((a, b) =>
    (a.group + a.name).localeCompare(b.group + b.name),
  ),
});

let failed = 0;
for (const [name, files, expected] of cases) {
  try {
    assert.deepStrictEqual(sortItems(summary(files)), sortItems(expected));
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
