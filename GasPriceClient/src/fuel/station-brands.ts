export const stationLogoAssets = {
  agragas: require('@/assets/images/stations/agragas.png'),
  amigo: require('@/assets/images/stations/amigo.png'),
  bluenergy: require('@/assets/images/stations/bluenergy.png'),
  caltex: require('@/assets/images/stations/caltex.png'),
  centrumfuel: require('@/assets/images/stations/centrumfuel.png'),
  cityoil: require('@/assets/images/stations/cityoil.png'),
  cleanfuel: require('@/assets/images/stations/cleanfuel.png'),
  echofuels: require('@/assets/images/stations/echofuels.png'),
  ecooil: require('@/assets/images/stations/ecooil.png'),
  filoil: require('@/assets/images/stations/filoil.png'),
  filpride: require('@/assets/images/stations/filpride.png'),
  flexfuel: require('@/assets/images/stations/flexfuel.png'),
  flyingv: require('@/assets/images/stations/flyingv.png'),
  fuelexpress: require('@/assets/images/stations/fuelexpress.png'),
  fuelstar: require('@/assets/images/stations/fuelstar.png'),
  fulfil: require('@/assets/images/stations/fulfil.png'),
  fuzion: require('@/assets/images/stations/fuzion.png'),
  galaxi: require('@/assets/images/stations/galaxi.png'),
  gasso: require('@/assets/images/stations/gasso.png'),
  globaloil: require('@/assets/images/stations/globaloil.png'),
  greenoil: require('@/assets/images/stations/greenoil.png'),
  gtoil: require('@/assets/images/stations/gtoil.png'),
  gulf: require('@/assets/images/stations/gulf.png'),
  hebron: require('@/assets/images/stations/hebron.png'),
  ifuel: require('@/assets/images/stations/ifuel.png'),
  jetti: require('@/assets/images/stations/jetti.png'),
  jrgfuelhub: require('@/assets/images/stations/jrgfuelhub.png'),
  kkkturbo: require('@/assets/images/stations/kkkturbo.png'),
  maxifuel: require('@/assets/images/stations/maxifuel.png'),
  metrooil: require('@/assets/images/stations/metrooil.png'),
  mygas: require('@/assets/images/stations/mygas.png'),
  neupetro: require('@/assets/images/stations/neupetro.png'),
  orangefuel: require('@/assets/images/stations/orangefuel.png'),
  petrogazz: require('@/assets/images/stations/petrogazz.png'),
  petrolinc: require('@/assets/images/stations/petrolinc.png'),
  petron: require('@/assets/images/stations/petron.png'),
  phoenix: require('@/assets/images/stations/phoenix.png'),
  planetgas: require('@/assets/images/stations/planetgas.png'),
  powerfill: require('@/assets/images/stations/powerfill.png'),
  ptt: require('@/assets/images/stations/ptt.png'),
  redoil: require('@/assets/images/stations/redoil.png'),
  rephil: require('@/assets/images/stations/rephil.png'),
  saversfuel: require('@/assets/images/stations/saversfuel.png'),
  seaoil: require('@/assets/images/stations/seaoil.svg'),
  shell: require('@/assets/images/stations/shell.svg'),
  smartfuels: require('@/assets/images/stations/smartfuels.png'),
  sprint: require('@/assets/images/stations/sprint.png'),
  starfuel: require('@/assets/images/stations/starfuel.png'),
  staroil: require('@/assets/images/stations/staroil.png'),
  titanium: require('@/assets/images/stations/titanium.png'),
  totalenergies: require('@/assets/images/stations/totalenergies.png'),
  tpcenergy: require('@/assets/images/stations/tpcenergy.png'),
  unioil: require('@/assets/images/stations/unioil.png'),
  unofuel: require('@/assets/images/stations/unofuel.png'),
  veloxenergy: require('@/assets/images/stations/veloxenergy.png'),
  wheelrider: require('@/assets/images/stations/wheelrider.png'),
  wiloil: require('@/assets/images/stations/wiloil.png'),
};

export function stationBrand(value: string) {
  const key = value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  switch (key) {
    case 'pilipinasshell':
    case 'pilipinasshellpetroleumcorp':
    case 'pilipinasshellpetroleumcorporation':
    case 'shellpilipinas':
    case 'shellpilipinascorp':
    case 'shellpilipinascorporation':
    case 'shell': return { name: 'Shell', logo: 'shell' } as const;
    case 'seaoilphilippines':
    case 'seaoilphilippinescorp':
    case 'seaoilphilippinecorp':
    case 'seaoilphilippinescorporation':
    case 'seaoil': return { name: 'Seaoil', logo: 'seaoil' } as const;
    case 'unioilpetroleumphilippines':
    case 'unioilpetroleumphilippinesinc':
    case 'unioil': return { name: 'Unioil', logo: 'unioil' } as const;
    case 'totalenergies':
    case 'totalenergiesmarketingphilippines':
    case 'totalenergiesmarketingphilippinesinc':
    case 'totalphilippines':
    case 'totalphilippinescorp':
    case 'total': return { name: 'Total', logo: 'totalenergies' } as const;
    case 'caltex': return { name: 'Caltex', logo: 'caltex' } as const;
    case 'cleanfuel': return { name: 'Cleanfuel', logo: 'cleanfuel' } as const;
    case 'ecooil': return { name: 'EcoOil', logo: 'ecooil' } as const;
    case 'cityoilphilinc':
    case 'cityoil': return { name: 'City Oil', logo: 'cityoil' } as const;
    case 'filprideresources':
    case 'filprideresourcesinc':
    case 'filpride': return { name: 'Filpride', logo: 'filpride' } as const;
    case 'filprideresourcesmobility':
    case 'filpridemobility': return { name: 'Filpride/Mobility', logo: 'filpride' } as const;
    case 'flyingv': return { name: 'Flying V', logo: 'flyingv' } as const;
    case 'hebroncorp':
    case 'hebroncorporation':
    case 'hebron': return { name: 'Hebron', logo: 'hebron' } as const;
    case 'jettipetroleum':
    case 'jettipetroleuminc':
    case 'jetti': return { name: 'Jetti', logo: 'jetti' } as const;
    case 'pttphilippines':
    case 'pttphilippinescorp':
    case 'pttphilippinescorporation':
    case 'ptt': return { name: 'PTT', logo: 'ptt' } as const;
    case 'petrogazzventuresphilippinescorp':
    case 'petrogazzventuresphilippinescorporation':
    case 'petrogazz': return { name: 'Petro Gazz', logo: 'petrogazz' } as const;
    case 'petroncorp':
    case 'petroncorporation':
    case 'petron': return { name: 'Petron', logo: 'petron' } as const;
    case 'phoenixpetroleum':
    case 'phoenixpetroleumphilippinesinc':
    case 'phoenix': return { name: 'Phoenix', logo: 'phoenix' } as const;
    case 'tpcenergy':
    case 'tpcenergycorp':
    case 'tpcenergycorporation': return { name: 'TPC Energy Corporation', logo: 'tpcenergy' } as const;
    case 'amigo': return { name: 'Amigo', logo: 'amigo' } as const;
    case 'bluenergyfuelstationinc':
    case 'bluenergyfuel':
    case 'bluenergy': return { name: 'Blu Energy', logo: 'bluenergy' } as const;
    case 'centrumfuel': return { name: 'Centrum Fuel', logo: 'centrumfuel' } as const;
    case 'echofuels': return { name: 'Echo Fuels', logo: 'echofuels' } as const;
    case 'filoilphilippines':
    case 'filoilphilippinescorp':
    case 'filoilphilippinescorporation':
    case 'filoil': return { name: 'Filoil', logo: 'filoil' } as const;
    case 'flexfuelpetroleumcorp':
    case 'flexfuelpetroleumcorporation':
    case 'flexfuel': return { name: 'Flex Fuel', logo: 'flexfuel' } as const;
    case 'petroventurecorp':
    case 'petroventurecorporation': return { name: 'Fuel Express', logo: 'fuelexpress' } as const;
    case 'fuelstar': return { name: 'Fuel Star', logo: 'fuelstar' } as const;
    case 'gassofueltrading':
    case 'gassofueltradinginc':
    case 'gasso': return { name: 'Gasso', logo: 'gasso' } as const;
    case 'globaloilhauz':
    case 'globaloil': return { name: 'Global Oil', logo: 'globaloil' } as const;
    case 'greenoil': return { name: 'Green Oil', logo: 'greenoil' } as const;
    case 'gtoil': return { name: 'GT Oil', logo: 'gtoil' } as const;
    case 'gulfoil':
    case 'gulf': return { name: 'Gulf', logo: 'gulf' } as const;
    case 'ifuel': return { name: 'iFuel', logo: 'ifuel' } as const;
    case 'kkkturbofuel':
    case 'kkkturbofuelcorporation':
    case 'kkkturbo': return { name: 'KKK Turbo', logo: 'kkkturbo' } as const;
    case 'maxifuelgasstationsinc':
    case 'maxifuel': return { name: 'MaxiFuel', logo: 'maxifuel' } as const;
    case 'metrooil': return { name: 'Metro Oil', logo: 'metrooil' } as const;
    case 'mygaspetroleum':
    case 'mygaspetroleumcorp':
    case 'mygaspetroleumcorporation':
    case 'mygas': return { name: 'MyGas', logo: 'mygas' } as const;
    case 'orangefuel': return { name: 'Orange Fuel', logo: 'orangefuel' } as const;
    case 'planetgas': return { name: 'Planet Gas', logo: 'planetgas' } as const;
    case 'powerfillpetroleumphilippinesinc':
    case 'powerfill': return { name: 'Power Fill', logo: 'powerfill' } as const;
    case 'redoil': return { name: 'Red Oil', logo: 'redoil' } as const;
    case 'rephilstation':
    case 'rephilstations':
    case 'rephil': return { name: 'Rephil', logo: 'rephil' } as const;
    case 'smartfuels': return { name: 'Smartfuels', logo: 'smartfuels' } as const;
    case 'staroil': return { name: 'Star Oil', logo: 'staroil' } as const;
    case 'unofuelinc':
    case 'unofuelincorporated':
    case 'unofuel': return { name: 'Uno Fuel', logo: 'unofuel' } as const;
    case 'veloxenergyphilippinescorp':
    case 'veloxenergyphilippinescorporation':
    case 'veloxenergy': return { name: 'Velox Energy', logo: 'veloxenergy' } as const;
    case 'wheelrider': return { name: 'Wheel Rider', logo: 'wheelrider' } as const;
    case 'wiloil': return { name: 'Wil Oil', logo: 'wiloil' } as const;
    case 'agragas': return { name: 'AgRa Gas', logo: 'agragas' } as const;
    case 'fulfil': return { name: 'Fulfil', logo: 'fulfil' } as const;
    case 'fuzion': return { name: 'Fuzion', logo: 'fuzion' } as const;
    case 'galaxipetroleum':
    case 'galaxipetroleumfuelinc':
    case 'galaxi': return { name: 'Galaxi', logo: 'galaxi' } as const;
    case 'jrgfuelhub': return { name: 'JRG Fuel Hub', logo: 'jrgfuelhub' } as const;
    case 'neupetro': return { name: 'NeuPetro', logo: 'neupetro' } as const;
    case 'petrolinc': return { name: 'Petrolinc', logo: 'petrolinc' } as const;
    case 'saversfuel': return { name: 'Savers Fuel', logo: 'saversfuel' } as const;
    case 'sprint': return { name: 'Sprint', logo: 'sprint' } as const;
    case 'starfuel': return { name: 'Star Fuel', logo: 'starfuel' } as const;
    case 'titanium': return { name: 'Titanium', logo: 'titanium' } as const;
    default: return { name: value.trim(), logo: null } as const;
  }
}

export const stationLogoCrops = {
  cleanfuel: { width: 301, left: -2 },
  ecooil: { width: 110, left: -4 },
};

// Other operators also use the Fuel Express name. Match Petro Venture's verified map locations.
const petroVentureStationIds = new Set([
  'traffic_a/13704802', // Anabu, Imus
  'traffic_a/1455081393', // Luciano, Trece Martires
  'traffic_a/1472773829', // Macabling, Santa Rosa
]);

export function stationMapBrand(value: string, stationId?: string) {
  if (stationId && petroVentureStationIds.has(stationId.replace(/^group:/, '')) && /^fuel\s*express$/i.test(value.trim())) {
    return stationBrand('Petro Venture Corporation');
  }
  switch (value.trim().toLowerCase()) {
    case 'centrum': return stationBrand('Centrum Fuel');
    case 'fil oil total gas station': return stationBrand('Total');
    case 'gazz':
    case 'gazz macatad': return stationBrand('Petro Gazz');
    case 'metro': return stationBrand('Metro Oil');
    case 'uno': return stationBrand('Uno Fuel');
  }
  const exact = stationBrand(value);
  if (exact.logo) return exact;
  const words = value.match(/[a-z0-9]+/gi) ?? [];
  if (words.some(word => word.toLowerCase() === 'gasul')) return undefined;
  const matches = new Map<keyof typeof stationLogoAssets, ReturnType<typeof stationBrand>>();
  for (let start = 0; start < words.length; start++) {
    let candidate = '';
    for (let end = start; end < words.length; end++) {
      candidate += words[end];
      const brand = stationBrand(candidate);
      if (brand.logo) matches.set(brand.logo, brand);
    }
  }
  return matches.size === 1 ? matches.values().next().value : undefined;
}
