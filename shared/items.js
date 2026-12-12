// Catalogue du magasin. Chaque objet a un modèle 3D réel (variante "model") rendu sur le personnage.
export const SLOTS = ['skis', 'top', 'bottom', 'suit', 'gloves', 'helmet', 'goggles', 'mask', 'protection', 'backpack', 'poles', 'accessory'];
export const SLOT_LABEL = {
  skis: 'Skis', top: 'Haut', bottom: 'Bas', suit: 'Combinaison', gloves: 'Gants', helmet: 'Casque', goggles: 'Lunettes / Masque',
  mask: 'Cagoule / Tour de cou', protection: 'Protection', backpack: 'Sac à dos', poles: 'Bâtons', accessory: 'Accessoire',
};
export const SHOP_CATEGORIES = [
  { id: 'skis', name: 'Skis', slots: ['skis'] },
  { id: 'clothes', name: 'Vêtements', slots: ['top', 'bottom', 'suit', 'gloves'] },
  { id: 'protect', name: 'Protection', slots: ['helmet', 'goggles', 'mask', 'protection'] },
  { id: 'acc', name: 'Accessoires', slots: ['backpack', 'poles', 'accessory'] },
];
export const SKI_TYPES = {
  freestyle: { label: 'Freestyle', desc: 'Twin-tip, léger : rotations et pop améliorés.' },
  freeride: { label: 'Freeride', desc: 'Large et stable : réceptions plus tolérantes.' },
  allmountain: { label: 'All-mountain', desc: 'Polyvalent, équilibré.' },
  race: { label: 'Compétition', desc: 'Carres affûtées : vitesse de pointe et accroche.' },
};

const I = [];
const add = (o) => I.push({ level: 1, price: 0, stats: null, ...o });

// ---- Skis (stats réelles utilisées par la physique) ----
add({ id: 'ski_starter', slot: 'skis', name: 'Rental Ski', model: 'allmountain', type: 'allmountain', colors: [0x3d5a80, 0xe0e0e0], pattern: 'stripes', price: 0, stats: { speed: 1, turn: 1, pop: 1, spin: 1, stability: 1 } });
add({ id: 'ski_park_lime', slot: 'skis', name: 'Park Twin Lime', model: 'freestyle', type: 'freestyle', colors: [0xb6f500, 0x111111], pattern: 'dots', price: 450, stats: { speed: 0.98, turn: 1.05, pop: 1.08, spin: 1.08, stability: 0.98 } });
add({ id: 'ski_park_flame', slot: 'skis', name: 'Flame Twin', model: 'freestyle', type: 'freestyle', colors: [0xff5a1f, 0x1b1b1b], pattern: 'flames', price: 900, level: 3, stats: { speed: 1, turn: 1.06, pop: 1.1, spin: 1.12, stability: 1 } });
add({ id: 'ski_park_camo', slot: 'skis', name: 'Camo Jib', model: 'freestyle', type: 'freestyle', colors: [0x4b5d3a, 0x9a8c5a], pattern: 'camo', price: 700, level: 2, stats: { speed: 0.97, turn: 1.08, pop: 1.06, spin: 1.1, stability: 1 } });
add({ id: 'ski_park_pro', slot: 'skis', name: 'Cork Pro Model', model: 'freestyle', type: 'freestyle', colors: [0x7a2cff, 0x00e5ff], pattern: 'gradient', price: 2200, level: 7, stats: { speed: 1.02, turn: 1.08, pop: 1.14, spin: 1.15, stability: 1.04 } });
add({ id: 'ski_fr_powder', slot: 'skis', name: 'Powder Fat 112', model: 'freeride', type: 'freeride', colors: [0xffffff, 0x1d70b8], pattern: 'mountains', price: 800, level: 2, stats: { speed: 1.04, turn: 0.95, pop: 1.02, spin: 0.97, stability: 1.12 } });
add({ id: 'ski_fr_wood', slot: 'skis', name: 'Timber Freeride', model: 'freeride', type: 'freeride', colors: [0x9b6a3c, 0x2b1a0e], pattern: 'wood', price: 1300, level: 4, stats: { speed: 1.06, turn: 0.98, pop: 1.04, spin: 0.98, stability: 1.15 } });
add({ id: 'ski_am_ocean', slot: 'skis', name: 'Ocean All-Mountain', model: 'allmountain', type: 'allmountain', colors: [0x0aa3c2, 0xffffff], pattern: 'waves', price: 600, level: 1, stats: { speed: 1.04, turn: 1.04, pop: 1.03, spin: 1.03, stability: 1.04 } });
add({ id: 'ski_am_check', slot: 'skis', name: 'Checker AM', model: 'allmountain', type: 'allmountain', colors: [0x111111, 0xf2f2f2], pattern: 'checker', price: 950, level: 3, stats: { speed: 1.05, turn: 1.05, pop: 1.04, spin: 1.04, stability: 1.05 } });
add({ id: 'ski_race_gs', slot: 'skis', name: 'GS Race 188', model: 'race', type: 'race', colors: [0xd7192a, 0xffffff], pattern: 'race', price: 1200, level: 4, stats: { speed: 1.1, turn: 1.1, pop: 0.94, spin: 0.92, stability: 1.05 } });
add({ id: 'ski_race_dh', slot: 'skis', name: 'Downhill 215', model: 'race', type: 'race', colors: [0xffd400, 0x111111], pattern: 'race', price: 2500, level: 8, stats: { speed: 1.15, turn: 1.04, pop: 0.92, spin: 0.9, stability: 1.1 } });

// ---- Hauts ----
add({ id: 'top_basic', slot: 'top', name: 'Veste Basique', model: 'jacket', colors: [0x2d6cdf, 0x1b1b1b], price: 0 });
add({ id: 'top_red_jacket', slot: 'top', name: 'Veste Alpine Rouge', model: 'jacket', colors: [0xd62828, 0xf1f1f1], price: 300 });
add({ id: 'top_parka_olive', slot: 'top', name: 'Parka Longue Olive', model: 'coat', colors: [0x55603a, 0xc8b273], price: 550, level: 2 });
add({ id: 'top_parka_black', slot: 'top', name: 'Manteau Long Noir', model: 'coat', colors: [0x1a1a1f, 0xe63946], price: 700, level: 3 });
add({ id: 'top_anorak_tie', slot: 'top', name: 'Anorak Retro', model: 'anorak', colors: [0xff8fab, 0x6a4c93], price: 500, level: 2 });
add({ id: 'top_anorak_mint', slot: 'top', name: 'Anorak Menthe', model: 'anorak', colors: [0x7bdcb5, 0x14213d], price: 450 });
add({ id: 'top_puffer_yel', slot: 'top', name: 'Doudoune Jaune', model: 'puffer', colors: [0xffc300, 0x222222], price: 650, level: 3 });
add({ id: 'top_puffer_white', slot: 'top', name: 'Doudoune Glacier', model: 'puffer', colors: [0xf0f4f8, 0x3a86ff], price: 800, level: 5 });
add({ id: 'top_race', slot: 'top', name: 'Haut de Course', model: 'race_top', colors: [0x0b3d91, 0xffffff], price: 400, level: 4 });
// ---- Bas ----
add({ id: 'bot_basic', slot: 'bottom', name: 'Pantalon Basique', model: 'pants', colors: [0x22252b, 0x555555], price: 0 });
add({ id: 'bot_cargo_sand', slot: 'bottom', name: 'Pantalon Cargo Sable', model: 'baggy', colors: [0xc2a878, 0x6b5b3e], price: 350 });
add({ id: 'bot_baggy_camo', slot: 'bottom', name: 'Baggy Camo', model: 'baggy', colors: [0x5a6b3c, 0x2d331f], price: 500, level: 2 });
add({ id: 'bot_bib_red', slot: 'bottom', name: 'Salopette Rouge', model: 'bib', colors: [0xc1121f, 0x111111], price: 600, level: 2 });
add({ id: 'bot_bib_blue', slot: 'bottom', name: 'Salopette Bleu Nuit', model: 'bib', colors: [0x1d3557, 0xa8dadc], price: 600, level: 3 });
add({ id: 'bot_pants_white', slot: 'bottom', name: 'Pantalon Blanc', model: 'pants', colors: [0xf4f4f4, 0x999999], price: 400, level: 4 });
// ---- Combinaisons ----
add({ id: 'suit_retro', slot: 'suit', name: 'Combinaison Rétro 80s', model: 'onesie', colors: [0x00b4d8, 0xff006e], price: 1200, level: 4 });
add({ id: 'suit_race', slot: 'suit', name: 'Combinaison de Course', model: 'race_suit', colors: [0xe63946, 0xf1faee], price: 1500, level: 6 });
add({ id: 'suit_gold', slot: 'suit', name: 'Combinaison Or Champion', model: 'race_suit', colors: [0xd4af37, 0x111111], price: 3200, level: 10 });
// ---- Gants ----
add({ id: 'glove_basic', slot: 'gloves', name: 'Gants Noirs', model: 'gloves', colors: [0x1b1b1b, 0x444444], price: 0 });
add({ id: 'glove_mitt_red', slot: 'gloves', name: 'Moufles Rouges', model: 'mittens', colors: [0xd00000, 0xffffff], price: 150 });
add({ id: 'glove_park', slot: 'gloves', name: 'Gants Park Orange', model: 'gloves', colors: [0xff7b00, 0x111111], price: 200, level: 2 });
add({ id: 'glove_leather', slot: 'gloves', name: 'Gants Cuir', model: 'gloves', colors: [0x7f4f24, 0x3b2a1a], price: 350, level: 3 });
// ---- Casques ----
add({ id: 'helm_basic', slot: 'helmet', name: 'Casque Basique', model: 'helmet', colors: [0xeeeeee, 0x333333], price: 0 });
add({ id: 'helm_matte', slot: 'helmet', name: 'Casque Mat Noir', model: 'helmet', colors: [0x202020, 0x8d99ae], price: 300 });
add({ id: 'helm_neon', slot: 'helmet', name: 'Casque Néon', model: 'helmet', colors: [0x39ff14, 0x111111], price: 450, level: 2 });
add({ id: 'helm_race', slot: 'helmet', name: 'Casque de Course', model: 'race_helmet', colors: [0xffffff, 0xe63946], price: 900, level: 5 });
add({ id: 'helm_beanie', slot: 'helmet', name: 'Bonnet Pompon', model: 'beanie', colors: [0xe76f51, 0xf4a261], price: 120 });
// ---- Lunettes / masques ----
add({ id: 'gog_basic', slot: 'goggles', name: 'Masque Basique', model: 'goggles', colors: [0x222222, 0xffa500], price: 0 });
add({ id: 'gog_blue', slot: 'goggles', name: 'Masque Iridium Bleu', model: 'goggles', colors: [0xffffff, 0x2196f3], price: 250 });
add({ id: 'gog_gold', slot: 'goggles', name: 'Masque Or', model: 'goggles', colors: [0x111111, 0xffd700], price: 400, level: 3 });
add({ id: 'gog_big', slot: 'goggles', name: 'Masque XL Sphérique', model: 'big_goggles', colors: [0x7209b7, 0xff4d6d], price: 600, level: 4 });
add({ id: 'gog_sun', slot: 'goggles', name: 'Lunettes de Soleil', model: 'sunglasses', colors: [0x111111, 0x333333], price: 180 });
// ---- Cagoules / tours de cou ----
add({ id: 'mask_buff', slot: 'mask', name: 'Tour de Cou', model: 'buff', colors: [0x264653, 0x2a9d8f], price: 100 });
add({ id: 'mask_buff_skull', slot: 'mask', name: 'Tour de Cou Fluo', model: 'buff', colors: [0xff006e, 0xfb5607], price: 200, level: 2 });
add({ id: 'mask_bala', slot: 'mask', name: 'Cagoule Intégrale', model: 'balaclava', colors: [0x111111, 0x333333], price: 300, level: 3 });
// ---- Protections ----
add({ id: 'prot_back', slot: 'protection', name: 'Dorsale', model: 'back', colors: [0x333333, 0xff5400], price: 350, level: 2 });
add({ id: 'prot_knee', slot: 'protection', name: 'Genouillères', model: 'knee', colors: [0x111111, 0x00b4d8], price: 250 });
add({ id: 'prot_full', slot: 'protection', name: 'Gilet de Protection', model: 'vest', colors: [0x1b263b, 0xffb703], price: 600, level: 4 });
// ---- Sacs ----
add({ id: 'bag_small', slot: 'backpack', name: 'Sac Park 12L', model: 'small', colors: [0x3a0ca3, 0xf72585], price: 250 });
add({ id: 'bag_large', slot: 'backpack', name: 'Sac Freeride 30L', model: 'large', colors: [0xe76f51, 0x264653], price: 450, level: 2 });
add({ id: 'bag_avy', slot: 'backpack', name: 'Sac Airbag Avalanche', model: 'avalanche', colors: [0xd00000, 0x222222], price: 900, level: 5 });
// ---- Bâtons ----
add({ id: 'pole_basic', slot: 'poles', name: 'Bâtons Alu', model: 'standard', colors: [0xb0b0b0, 0x111111], price: 0 });
add({ id: 'pole_park', slot: 'poles', name: 'Bâtons Park Courts', model: 'park', colors: [0xff006e, 0x111111], price: 200 });
add({ id: 'pole_race', slot: 'poles', name: 'Bâtons Course Galbés', model: 'race', colors: [0xffd60a, 0x111111], price: 500, level: 4 });
add({ id: 'pole_wood', slot: 'poles', name: 'Bâtons Bambou', model: 'standard', colors: [0xc9a227, 0x4a3b1a], price: 300, level: 2 });
// ---- Accessoires ----
add({ id: 'acc_cam', slot: 'accessory', name: 'Caméra Casque', model: 'camera', colors: [0x111111, 0x888888], price: 400, level: 2 });
add({ id: 'acc_phones', slot: 'accessory', name: 'Casque Audio', model: 'headphones', colors: [0xffffff, 0x00b4d8], price: 350 });
add({ id: 'acc_scarf', slot: 'accessory', name: 'Écharpe', model: 'scarf', colors: [0x9d0208, 0xf48c06], price: 150 });
add({ id: 'acc_pompom', slot: 'accessory', name: 'Pompon Géant', model: 'pompom', colors: [0xffbe0b, 0xffffff], price: 250, level: 3 });

export const ITEMS = I;
export const itemById = (id) => I.find((x) => x.id === id);
export const DEFAULT_OWNED = I.filter((x) => x.price === 0).map((x) => x.id);
export const DEFAULT_EQUIP = { skis: 'ski_starter', top: 'top_basic', bottom: 'bot_basic', gloves: 'glove_basic', helmet: 'helm_basic', goggles: 'gog_basic', poles: 'pole_basic' };
export const UNEQUIPPABLE = new Set(['suit', 'mask', 'protection', 'backpack', 'accessory', 'top', 'bottom', 'helmet', 'goggles', 'poles', 'gloves']); // slots pouvant être vidés (sauf skis)
export function skiStats(equip) { return (itemById(equip?.skis) || itemById('ski_starter')).stats; }
