// Recomendacao de perfil (porta do server.py) + traducao para configuracoes do CuraEngine.
const DENSIDADE = {PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, NYLON: 1.14, PA: 1.14, PC: 1.20};
export const pesoGramas = (mm3, material) => mm3 / 1000 * (DENSIDADE[String(material).trim().toUpperCase()] || DENSIDADE.PLA);

export const MATERIALS = {PLA: [220, 85], PETG: [235, 75], TPU: [220, 50]};

export function recommend(a) {
  const {finish, pretty, strong, speed = 'normal', support = 'tree'} = a;
  const why = [];
  let layer;
  if (finish && pretty) { layer = 0.16; why.push('Vai lixar/pintar e quer bonito: camada 0,16 mm. A lixa apaga as marcas, então não compensa ir mais fino.'); }
  else if (finish) { layer = 0.20; why.push('Vai lixar/pintar: camada 0,20 mm. As marcas de camada saem na lixa, então 0,20 economiza tempo.'); }
  else if (pretty) { layer = 0.12; why.push('Sem acabamento e precisa ficar bonito: camada 0,12 mm para a peça sair boa direto da mesa.'); }
  else { layer = 0.20; why.push('Sem acabamento e sem exigência visual: camada 0,20 mm, o mais econômico.'); }
  let walls = (finish || pretty) ? 3 : 2;
  if (strong) { walls = 4; why.push('Peça de uso/resistente: 4 paredes e preenchimento maior.'); }
  const infill = strong ? 25 : (pretty ? 15 : 10);
  let sp = {rapida: [80, 150, 200], normal: [60, 120, 150], capricho: [40, 80, 100]}[speed] || [60, 120, 150];
  if (pretty && speed === 'rapida') { sp = [60, 120, 150]; why.push('Para ficar bonito a parede externa não passa de 60 mm/s, mesmo no modo rápido.'); }
  why.push({tree: 'Suporte em árvore: galhos que tocam a peça só onde precisa. Nos testes gastou cerca de 13% menos material e 15% menos tempo que o suporte normal, e sai mais fácil.',
    normal: 'Suporte normal: colunas firmes sob os balanços. Mais estável, mas gasta mais material e deixa mais marcas.',
    none: 'Sem suporte: balanços podem ficar caídos ou falhar.',
    minimal: 'Suporte mínimo: galhos bem finos, só sob balanços muito inclinados (mais de 62°). Gasta o mínimo, mas pode deixar marcas ou falhar em balanços suaves.'}[support]);
  why.push({rapida: 'Velocidade rápida.', normal: 'Velocidade normal.', capricho: 'Velocidade de capricho: parede externa lenta, sem marcas de vibração.'}[speed]);
  return {layer, walls, infill, outer: sp[0], inner: sp[1], infillSpeed: sp[2], top: layer <= 0.12 ? 5 : 4, bottom: 4, why};
}

import {gcodeBounds} from './machines.js';

export function erroTemperatura(nozzle, bed, maquinas) {
  if (!Number.isFinite(nozzle) || nozzle < 150) return 'Informe a temperatura do bico a partir de 150°C.';
  if (!Number.isFinite(bed) || bed < 0) return 'Informe a temperatura da mesa a partir de 0°C.';
  for (const m of maquinas) {
    if (nozzle > m.nozMax || bed > m.bedMax) return `Limites da ${m.name}: bico até ${m.nozMax}°C e mesa até ${m.bedMax}°C. Ajuste ou desmarque a impressora.`;
  }
  return null;
}

export const SUPPORT_DEFAULTS = {where: 'everywhere', angle: 45, density: 15, pattern: 'zigzag', roof: false, xy: 0.8, z: 0.2, treeAngle: 50, treeDia: 2, treeDist: 4};
const GLOBAL = new Set(['machine_width', 'machine_depth', 'machine_height', 'layer_height', 'layer_height_0', 'adhesion_type',
  'machine_start_gcode', 'machine_end_gcode', 'machine_heated_bed']);

// settings: {nozzle, bed}; rec: recommend(); opts: {support, brim}; machine: item de MACHINES; extras: ajustes avancados (Premium)
export function curaOverrides(settings, rec, opts, machine, extras) {
  const lw = 0.4, gb = gcodeBounds(machine, settings.nozzle, settings.bed, opts.area);
  const o = {
    layer_height: rec.layer, layer_height_0: 0.2,
    machine_width: machine.w, machine_depth: machine.d, machine_height: machine.h,
    machine_start_gcode: gb.start,
    machine_end_gcode: gb.end,
    wall_line_count: rec.walls, top_layers: rec.top, bottom_layers: rec.bottom,
    infill_sparse_density: rec.infill, infill_pattern: 'grid', infill_line_distance: +(lw * 100 / rec.infill * 2).toFixed(2),
    speed_wall_0: rec.outer, speed_wall_x: rec.inner, speed_infill: rec.infillSpeed, speed_print: rec.inner,
    speed_topbottom: Math.min(rec.outer, 60), speed_layer_0: 25, speed_travel: 150,
    material_print_temperature: settings.nozzle, material_print_temperature_layer_0: settings.nozzle,
    material_initial_print_temperature: settings.nozzle, material_final_print_temperature: settings.nozzle,
    material_bed_temperature: settings.bed, material_bed_temperature_layer_0: settings.bed,
    retraction_enable: true, retraction_amount: 0.8, retraction_retract_speed: 30, retraction_prime_speed: 30,
    adhesion_type: opts.brim ? 'brim' : 'skirt',
    support_enable: opts.support !== 'none'
  };
  if (opts.brim) o.brim_line_count = 10;
  // suporte (personalizavel): tipo + onde + angulo + distancias + interface; arvore e normal tem parametros proprios
  const minimal = opts.support === 'minimal';   // arvore fina, so nos balancos essenciais
  const sc = Object.assign({}, SUPPORT_DEFAULTS, opts.sup || {}, minimal ? {angle: 62, where: 'everywhere', roof: false, xy: 1.0, z: 0.25, treeDia: 1.5, treeDist: 7, treeAngle: 55} : {});
  if (opts.support !== 'none') {
    Object.assign(o, {support_type: sc.where, support_angle: sc.angle, support_xy_distance: sc.xy, support_z_distance: sc.z,
      support_roof_enable: !!sc.roof, support_interface_enable: !!sc.roof});
    if (opts.support === 'tree' || minimal) Object.assign(o, {support_structure: 'tree', support_tree_angle: sc.treeAngle, support_tree_branch_diameter: sc.treeDia,
      support_tree_branch_distance: sc.treeDist, support_tree_branch_diameter_angle: 7, support_tree_collision_resolution: 0.4});
    else Object.assign(o, {support_structure: 'normal', support_pattern: sc.pattern, support_infill_rate: sc.density,
      support_line_distance: +(lw * 100 / sc.density * ({grid: 2, triangles: 3}[sc.pattern] || 1)).toFixed(2)});
  }
  if (machine.speedBoost) {   // maquinas rapidas (ex.: Bambu): escala as velocidades da receita, com teto
    const b = machine.speedBoost;
    Object.assign(o, {speed_wall_0: Math.min(Math.round(rec.outer * b), 150), speed_wall_x: Math.min(Math.round(rec.inner * b), 250), speed_infill: Math.min(Math.round(rec.infillSpeed * b), 300),
      speed_print: Math.min(Math.round(rec.inner * b), 250), speed_topbottom: Math.min(Math.round(rec.outer * b * .8), 120), speed_layer_0: 50, speed_travel: 400});
    o.speed_topbottom = Math.min(o.speed_topbottom, o.speed_wall_0);
  }
  if (extras) {   // configuracoes extras (Premium); so aplica o que foi preenchido
    const E = extras, set = (k, v) => { if (v !== undefined && v !== '' && v !== null && !Number.isNaN(v)) o[k] = v; };
    set('infill_pattern', E.pattern);
    if (E.pattern && E.pattern !== 'grid') delete o.infill_line_distance, o.infill_line_distance = +(lw * 100 / rec.infill * ({grid: 2, lines: 1, triangles: 3, cubic: 3, gyroid: 2}[E.pattern] || 2)).toFixed(2);
    set('speed_travel', E.travel); set('speed_layer_0', E.firstSpeed);
    if (E.retract !== undefined && E.retract !== '') { o.retraction_enable = +E.retract > 0; set('retraction_amount', +E.retract); }
    set('retraction_retract_speed', E.retractSpeed); set('retraction_prime_speed', E.retractSpeed);
    if (E.fan !== undefined && E.fan !== '') { o.cool_fan_enabled = +E.fan > 0; set('cool_fan_speed', +E.fan); }
    set('material_flow', E.flow);
    set('adhesion_type', E.adhesion);
    if (E.adhesion === 'brim') o.brim_line_count = o.brim_line_count || 10;
  }
  return Object.entries(o).map(([key, value]) => ({scope: GLOBAL.has(key) ? 'g' : 'e0', key, value}));
}
