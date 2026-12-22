// Shared by the static form and Node. Do not depend on DOM APIs here.
export const pharmacyNames = Object.freeze({
  drogariasaopaulo: 'Drogaria São Paulo',
  drogariaspacheco: 'Drogarias Pacheco',
  drogariavenancio: 'Drogaria Venancio',
});
export const storeNames = {
  amazon: 'Amazon', kabum: 'KaBuM', mercadolivre: 'Mercado Livre', magalu: 'Magalu', ...pharmacyNames,
};

export function supportsPharmacySearch(name) {
  return ['fralda', 'lenços umedecidos'].includes(family(name));
}

const routes = [
  ['amazon', /^(?:www\.)?amazon\.com\.br$/, /^\/(?:([^/]+)\/)?(?:dp|gp\/product)\/([a-z0-9]{10})(?:\/ref=[^/]*)?\/?$/i],
  ['kabum', /^(?:www\.)?kabum\.com\.br$/, /^\/produto\/(\d+)(?:\/([^/]+))?\/?$/],
  ['mercadolivre', /^(?:www\.)?mercadolivre\.com\.br$/, /^\/(?:([^/]+)\/)?p\/(MLB\d+)\/?$/i],
  ['mercadolivre', /^produto\.mercadolivre\.com\.br$/, /^\/(MLB-\d+)(?:-([^/]+))?\/?$/i],
  ['magalu', /^(?:www\.)?magazineluiza\.com\.br$/, /^\/([^/]+)\/p\/([a-z0-9]+)(?:\/[a-z0-9-]+){0,2}\/?$/i],
];

export function productLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      /%2f|%5c|%00|%25/i.test(url.pathname)) return null;
    for (const [store, host, pattern] of routes) {
      if (!host.test(url.hostname)) continue;
      const match = url.pathname.match(pattern);
      if (!match) continue;
      const idFirst = store === 'kabum' || url.hostname.startsWith('produto.');
      const id = match[idFirst ? 1 : 2].toUpperCase();
      const slug = decodeURIComponent(match[idFirst ? 2 : 1] || '').replace(/_JM$/i, '').replace(/[-_]+/g, ' ').trim();
      url.search = '';
      url.hash = '';
      return { url: url.href, store, id, slug };
    }
  } catch { return null; }
  return null;
}

export function plain(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function canonical(value) {
  return plain(value).replace(/\bwi fi\b/g, 'wifi').replace(/\bfraldas\b/g, 'fralda').replace(/\b(?:pendrive|pen drive|flash drive)\b/g, 'pendrive')
    .replace(/\blenco\b/g, 'lencos').replace(/\bumedecido\b/g, 'umedecidos')
    .replace(/\b(?:usb )?(?:tipo|type) c\b|\busb c\b/g, 'usbc')
    .replace(/\b(?:usb )?(?:tipo|type) a\b|\busb a\b/g, 'usba')
    .replace(/\bmicro sd ?xc\b/g, 'microsdxc').replace(/\bddr ([345])\b/g, 'ddr$1')
    .replace(/\b(\d+) (gb|tb|hz|mm|mhz)\b/g, '$1$2').replace(/\bhead set\b/g, 'headset')
    .replace(/\b(?:tkl|tenkeyless)\b/g, 'tkl').replace(/\bblack\b/g, 'preto').replace(/\bwhite\b/g, 'branco');
}

const families = [
  ['fralda', 'higiene', /\bfralda\b/], ['lenços umedecidos', 'higiene', /\blencos? umedecidos?\b/],
  ['headset', 'audio', /\bheadset\b/], ['teclado', 'perifericos', /\bteclado\b/],
  ['notebook', 'hardware', /^(?:notebook|laptop)\b/], ['placa mãe', 'hardware', /\bplaca mae\b/],
  ['microSD', 'armazenamento', /\b(?:microsd\w*|micro sd|cartao de memoria)\b/],
  ['memória RAM', 'hardware', /\b(?:ram|memoria|ddr[345])\b(?!.*\b(?:cartao|microsdxc)\b)/],
  ['pendrive', 'armazenamento', /\bpendrive\b/], ['monitor', 'hardware', /\bmonitor\b/],
  ['echo', 'casa-inteligente', /\becho\b/], ['mouse', 'perifericos', /\bmouse\b/],
  ['smartphone', 'celulares', /\b(?:smartphone|iphone|celular)\b/],
  ['ração', 'pets', /\bracao\b/], ['café', 'mercado', /\bcafe\b/],
];
export function family(value) {
  const text = canonical(value);
  return families.find(([, , pattern]) => pattern.test(text))?.[0];
}

// Both the collector and the dashboard must recognize the same multipacks.
export function packQuantity(text) {
  // Count the contents of a pack before looking at labels such as "kit 2 fraldas".
  const packs = text.match(/\b(\d+)\s+pacotes?\b/i)
    || text.match(/\bkit\s+(?:com\s+|de\s+)?(\d+)\b(?!\s*[x×]\s*\d)/i);
  const contents = packs ? text.slice(packs.index + packs[0].length) : text;
  const count = contents.match(/(?:\b(\d+)\s*[x×]\s*)?(\d+)\s*(?:un|und|unds|unids?|unidades?|pe[cç]as?|pcs?|fraldas?|len[cç]os?|toalhas?)\b/i);
  // "Leve 60, pague 57 unidades" delivers 60, even though 57 is closer to the unit.
  const promo = plain(text).match(/\bleve (\d+)(?: (un\w*|fraldas?|lencos?|toalhas?))? (?:e )?pague (?:por )?(\d+)(?: (un\w*|fraldas?|lencos?|toalhas?))?\b/);
  if (promo && !packs && (promo[2] || promo[4]) && Number(promo[1]) > Number(promo[3]) && Number(promo[3]) > 0) {
    return Number(promo[1]);
  } else if (count && !promo) {
    const each = /\bcada\b/i.test(text) || (packs && /pacotes?$/i.test(packs[0]) && /^\s+(?:de|com)\s+\d+/i.test(contents));
    const total = text.match(/\btotal\s*(?:de\s*)?[:=]?\s*(\d+)\s*(?:un\w*|fraldas?|len[cç]os?|toalhas?)\b/i);
    if (total) return Number(total[1]);
    if (count[1]) return Number(count[1]) * Number(count[2]);
    if (packs && each) return Number(packs[1]) * Number(count[2]);
    if (!packs || Number(packs[1]) === 1) return Number(count[2]);
  }
}

export function specifications(value) {
  const text = canonical(value);
  const attributes = {};
  const kind = family(text);
  const get = re => text.match(re)?.[1];
  if (kind === 'echo') attributes.is_accessory = /\b(suporte|pedestal|capa|base|carregador|pelicula|cabo|case|adaptador|acessorio)\b/.test(text);
  if (kind === 'fralda') {
    const sizeText = text.replace(/\b(xx?) (gg?)\b/g, '$1$2');
    const sizes = new Set(sizeText.match(/\b(?:rn|x{0,2}gg?|m|p)\b/g));
    if (sizes.size === 1) attributes.size = [...sizes][0].toUpperCase();
    if (sizes.size > 1) attributes.size = 'indefinido';
    if (/\b(?:pants|roupinha|calca|shortinho|pull up)\b/.test(text)) attributes.diaper_style = 'pants';
  }
  if (kind === 'memória RAM' || kind === 'placa mãe' || kind === 'notebook') {
    attributes.memory_type = get(/\b(ddr[345])\b/);
    if (kind === 'memória RAM') {
      attributes.format = /\b(?:so ?dimm|notebook)\b/.test(text) ? 'sodimm' : /\b(?:dimm|desktop)\b/.test(text) ? 'dimm' : undefined;
      const kit = text.match(/\b(\d+)\s*x\s*(\d+)gb\b/);
      attributes.capacity_total_gb = kit ? Number(kit[1]) * Number(kit[2]) : Number(get(/\b(\d+)gb\b/)) || undefined;
    }
  }
  if (kind === 'notebook') {
    attributes.cpu_tier = get(/\b(i[3579])\b/);
    const disk = text.match(/\b(?:ssd|nvme) (\d+)(gb|tb)\b/) || text.match(/\b(\d+)(gb|tb) (?:ssd|nvme)\b/);
    if (disk) attributes.storage_gb = Number(disk[1]) * (disk[2] === 'tb' ? 1024 : 1);
    attributes.ram_gb = Number(get(/\b(\d+)gb (?:de )?(?:ram|ddr[345])\b/)) || undefined;
  }
  if (kind === 'placa mãe') {
    if (/\bwifi\b/.test(text)) attributes.wifi = !/\bsem wifi\b/.test(text);
    attributes.chipset = get(/\b([abhxz]\d{3}[a-z]?)\b/)?.replace(/^([abhxz]\d{3})[mi]$/, '$1');
  }
  if (kind === 'monitor') {
    const size = value.match(/\b(\d{2}(?:[.,]\d)?)\s*(?:"|''|”|pol(?:egadas?)?\b)/i);
    if (size) attributes.screen_inches = Number(size[1].replace(',', '.'));
    attributes.refresh_hz = Number(get(/\b(\d+)hz\b/)) || undefined;
    attributes.panel = get(/\b(ips|va|oled|tn)\b/);
    if (/\b(fhd|full hd|1920 ?x ?1080)\b/.test(text)) attributes.resolution = 'fhd';
    for (const name of ['hdmi', 'displayport']) if (text.split(' ').includes(name)) attributes[name] = true;
  }
  if (['pendrive', 'microSD'].includes(kind)) {
    attributes.capacity_total_gb = Number(get(/\b(\d+)gb\b/)) || undefined;
    if (kind === 'microSD') attributes.card_type = get(/\b(microsdxc|microsdhc)\b/);
  }
  if (kind === 'pendrive') attributes.connector = get(/\b(usbc)\b/) || get(/\b(usba)\b/);
  if (kind === 'teclado') {
    const finish = text.replace(/\b(?:iluminacao|led|backlight|luz) (?:preto|branco)\b/g, '');
    attributes.color = finish.match(/\b(branco|preto)\b/)?.[1];
    attributes.layout = get(/\b(abnt2|ansi|abnt)\b/);
    attributes.keyboard_format = get(/\b(tkl|compacto)\b/);
    const switchType = get(/\b(?:switch(?:es)?|gateron|outemu|cherry|kailh)(?: (?:gateron|outemu|cherry|kailh|mx|g|pro|gl))* (red|vermelho|blue|azul|brown|marrom|silver|prata)\b/);
    attributes.switch = ({ vermelho: 'red', azul: 'blue', marrom: 'brown', prata: 'silver' })[switchType] || switchType;
    attributes.mechanical = /\bmecanic[oa]\b/.test(text) || undefined;
  }
  if (kind === 'headset') {
    // A 3.5 mm plug is not a 5 mm driver.
    const driver = get(/\bdrivers? (?:de )?(\d{2,3})mm\b/) || get(/\b(\d{2,3})mm\b/);
    attributes.driver_mm = Number(driver) || undefined;
    attributes.connector = get(/\b(p3)\b/) || get(/\b(p2)\b/);
    if (/\bmultiplataforma\b/.test(text)) attributes.platform = 'multiplataforma';
  }
  return Object.fromEntries(Object.entries(attributes).filter(([, v]) => v !== undefined));
}

export function identityOf(name) {
  const brands = /\b(pampers|babysec|pom pom|huggies|logitech|sandisk|hyperx|acer|asus|kingston|samsung|apple|lenovo|dell|corsair)\b/;
  const brand = plain(name).match(brands)?.[1];
  const model = plain(name).match(/\b(?:k\d{3,4}|cloud stinger \d(?: core)?|echo (?:pop|dot|show)|b760m?|aspire go \d+|ultra luxe|iphone \d+(?: pro(?: max)?)?)\b/)?.[0];
  return { brand, model };
}

export function parseRequest(input) {
  const text = input.trim();
  const link = productLink(text);
  if (/^(?:\w+:|www\.)/i.test(text) && !link) throw new Error('Cole um link HTTPS de produto da Amazon Brasil, KaBuM, Mercado Livre ou Magalu.');
  const price = text.match(/\s+(?:at[ée]|por no m[áa]ximo|meta)\s*(?:r\$\s*)?([\d.]+(?:,\d{1,4})?)(?:\s*(?:por|\/)\s*(unidade|un|kg|gb|ml|l|g))?\s*$/i);
  const name = link ? link.slug : text.slice(0, price?.index ?? text.length).trim();
  const kind = family(name);
  const category = families.find(([label]) => label === kind)?.[1] || 'outros';
  const attrs = specifications(name);
  const { brand, model } = identityOf(name);
  const basis = price?.[2]?.toLowerCase() || (category === 'higiene' ? 'unit' : '');
  const amount = price?.[1];
  const target = amount && Number(amount.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(amount)
    ? amount.replaceAll('.', '').replace(',', '.') : amount);
  return {
    name, category, brand, model,
    ...(link && { original_url: link.url }),
    ...(target && { target_price: target }),
    ...(basis && { unit_rule: { basis: /^un/.test(basis) ? 'unit' : basis } }),
    required_attributes: attrs,
  };
}
