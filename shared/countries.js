// Pays (code ISO 3166-1 alpha-2 → nom). Le drapeau est dérivé du code.
export const COUNTRIES = {
  FR: 'France', BE: 'Belgique', CH: 'Suisse', CA: 'Canada', LU: 'Luxembourg', MC: 'Monaco', AD: 'Andorre', US: 'États-Unis', GB: 'Royaume-Uni', IE: 'Irlande',
  DE: 'Allemagne', AT: 'Autriche', IT: 'Italie', ES: 'Espagne', PT: 'Portugal', NL: 'Pays-Bas', DK: 'Danemark', NO: 'Norvège', SE: 'Suède', FI: 'Finlande',
  IS: 'Islande', PL: 'Pologne', CZ: 'Tchéquie', SK: 'Slovaquie', SI: 'Slovénie', HR: 'Croatie', HU: 'Hongrie', RO: 'Roumanie', BG: 'Bulgarie', GR: 'Grèce',
  TR: 'Turquie', UA: 'Ukraine', EE: 'Estonie', LV: 'Lettonie', LT: 'Lituanie', RS: 'Serbie', BA: 'Bosnie', AL: 'Albanie', LI: 'Liechtenstein',
  JP: 'Japon', KR: 'Corée du Sud', CN: 'Chine', TW: 'Taïwan', IN: 'Inde', AU: 'Australie', NZ: 'Nouvelle-Zélande', CL: 'Chili', AR: 'Argentine', BR: 'Brésil',
  MX: 'Mexique', CO: 'Colombie', PE: 'Pérou', MA: 'Maroc', DZ: 'Algérie', TN: 'Tunisie', SN: 'Sénégal', CI: 'Côte d\'Ivoire', ZA: 'Afrique du Sud', EG: 'Égypte',
  IL: 'Israël', LB: 'Liban', AE: 'Émirats arabes unis', SA: 'Arabie saoudite', IR: 'Iran', KZ: 'Kazakhstan', GE: 'Géorgie', AM: 'Arménie', RU: 'Russie', TH: 'Thaïlande',
  VN: 'Viêt Nam', PH: 'Philippines', ID: 'Indonésie', MY: 'Malaisie', SG: 'Singapour', HT: 'Haïti', CM: 'Cameroun', MG: 'Madagascar', RE: 'La Réunion',
};
export function flag(code) {
  if (!code || code.length !== 2) return '🏳️';
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
