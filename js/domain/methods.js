// 器具图标：methods/ 下的 PNG，按类型默认映射（冷萃无对应图，用 FA 图标兜底）
const METHOD_IMGS = ['methods/origami.png', 'methods/switchcup.png', 'methods/filter.png'];
const METHOD_IMG_BY_TYPE = {
  'pour-over': 'methods/origami.png',
  'immersion': 'methods/switchcup.png',
  'espresso': 'methods/filter.png',
  'cold-brew': '',
};

export { METHOD_IMGS, METHOD_IMG_BY_TYPE };
