export const stationLogoAssets = {
  caltex: require('@/assets/images/stations/caltex.png'),
  cleanfuel: require('@/assets/images/stations/cleanfuel.png'),
  ecooil: require('@/assets/images/stations/ecooil.png'),
  cityoil: require('@/assets/images/stations/cityoil.png'),
  filpride: require('@/assets/images/stations/filpride.png'),
  flyingv: require('@/assets/images/stations/flyingv.png'),
  hebron: require('@/assets/images/stations/hebron.png'),
  jetti: require('@/assets/images/stations/jetti.png'),
  petrogazz: require('@/assets/images/stations/petrogazz.png'),
  petron: require('@/assets/images/stations/petron.png'),
  phoenix: require('@/assets/images/stations/phoenix.png'),
  ptt: require('@/assets/images/stations/ptt.png'),
  shell: require('@/assets/images/stations/shell.svg'),
  seaoil: require('@/assets/images/stations/seaoil.svg'),
  totalenergies: require('@/assets/images/stations/totalenergies.png'),
  tpcenergy: require('@/assets/images/stations/tpcenergy.png'),
  unioil: require('@/assets/images/stations/unioil.png'),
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
    default: return { name: value.trim(), logo: null } as const;
  }
}

export const stationLogoCrops = {
  cleanfuel: { width: 301, left: -2 },
  ecooil: { width: 110, left: -4 },
};

export function stationMapBrand(value: string) {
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
