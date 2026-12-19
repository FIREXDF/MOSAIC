const assert = require('assert');
const ModUtils = require('../out/main/mod-utils/index.js').default;

const cases = {
  'sound/bank/fighter/se_sonic_c05.tonelabel': ['sonic', 'c05'],
  'sound/bank/fighter_voice/vc_mario_c03.nus3audio': ['mario', 'c03'],
  'sound/bank/fighter/se_ice_climber_c01.nus3bank': ['ice_climber', 'c01'],
  'fighter/mario/model/body/c00/model.numdlb': ['mario', 'c00'],
  'ui/replace/chara/chara_0/chara_0_mario_00.bntx': ['mario', 'c00'],
  'stage/battlefield/normal/model/x.nutexb': ['unknown', 'unknown'],
};

for (const [filePath, [fighter, slot]] of Object.entries(cases)) {
  assert.deepStrictEqual(ModUtils.getConflictGroupMetadata(filePath), {
    fighter,
    slot,
  });
}

console.log(`${Object.keys(cases).length} cases OK`);
