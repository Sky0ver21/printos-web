// Catalogo de impressoras. Medidas de mesa (w x d x h, mm) de especificacao publica: CONFIRA no seu equipamento
// (ou use "Personalizada"). So a Ender-3 V3 SE foi verificada com o fatiador; as demais usam G-code generico Marlin/Klipper.
export const MACHINES = [
  // Bambu Lab primeiro: e a marca mais usada entre makers. G-code generico (ver `bambu`): o PrintOS NAO gera o .gcode.3mf do Bambu Studio.
  {id: 'bb_a1mini', brand: 'Bambu Lab', name: 'A1 mini', w: 180, d: 180, h: 180, nozMax: 300, bedMax: 80, bambu: true, speedBoost: 2.0},
  {id: 'bb_a1', brand: 'Bambu Lab', name: 'A1', w: 256, d: 256, h: 256, nozMax: 300, bedMax: 100, bambu: true, speedBoost: 2.0},
  {id: 'bb_p1p', brand: 'Bambu Lab', name: 'P1P', w: 256, d: 256, h: 256, nozMax: 300, bedMax: 100, bambu: true, speedBoost: 2.0},
  {id: 'bb_p1s', brand: 'Bambu Lab', name: 'P1S', w: 256, d: 256, h: 256, nozMax: 300, bedMax: 100, bambu: true, speedBoost: 2.0},
  {id: 'bb_x1c', brand: 'Bambu Lab', name: 'X1 Carbon', w: 256, d: 256, h: 256, nozMax: 300, bedMax: 120, bambu: true, speedBoost: 2.0},
  {id: 'bb_h2d', brand: 'Bambu Lab', name: 'H2D', w: 325, d: 320, h: 325, nozMax: 350, bedMax: 120, bambu: true, speedBoost: 2.0, note: 'Mesa útil com um só bico.'},
  {id: 'ender3v3se', brand: 'Creality', name: 'Ender-3 V3 SE', w: 220, d: 220, h: 250, nozMax: 260, bedMax: 100, tested: true, note: 'Perfil completo, com o início/fim de G-code da Creality.'},
  {id: 'ender3v3ke', brand: 'Creality', name: 'Ender-3 V3 KE', w: 220, d: 220, h: 240, nozMax: 300, bedMax: 100, note: 'Firmware tipo Klipper. G-code genérico (sem macros próprias).'},
  {id: 'ender3v2', brand: 'Creality', name: 'Ender-3 V2', w: 220, d: 220, h: 250, nozMax: 260, bedMax: 100},
  {id: 'ender3', brand: 'Creality', name: 'Ender-3 / Ender-3 Pro', w: 220, d: 220, h: 250, nozMax: 255, bedMax: 100},
  {id: 'ender3s1', brand: 'Creality', name: 'Ender-3 S1 / S1 Pro', w: 220, d: 220, h: 270, nozMax: 260, bedMax: 100},
  {id: 'ender5', brand: 'Creality', name: 'Ender-5 / Ender-5 Pro', w: 220, d: 220, h: 300, nozMax: 260, bedMax: 100},
  {id: 'cr10', brand: 'Creality', name: 'CR-10 / CR-10 V2 / V3', w: 300, d: 300, h: 400, nozMax: 260, bedMax: 100},
  {id: 'k1', brand: 'Creality', name: 'K1 / K1C', w: 220, d: 220, h: 250, nozMax: 300, bedMax: 100, note: 'CoreXY Klipper. G-code genérico; ele não usa o PRINT_START do fabricante.'},
  {id: 'kobra2', brand: 'Anycubic', name: 'Kobra 2 / Kobra 2 Neo', w: 220, d: 220, h: 250, nozMax: 260, bedMax: 100},
  {id: 'i3mega', brand: 'Anycubic', name: 'i3 Mega / Mega S', w: 210, d: 210, h: 205, nozMax: 260, bedMax: 100},
  {id: 'neptune3', brand: 'Elegoo', name: 'Neptune 3 Pro', w: 225, d: 225, h: 280, nozMax: 260, bedMax: 100},
  {id: 'neptune4', brand: 'Elegoo', name: 'Neptune 4 / 4 Pro', w: 225, d: 225, h: 265, nozMax: 300, bedMax: 100, note: 'Firmware tipo Klipper. G-code genérico.'},
  {id: 'x2', brand: 'Artillery', name: 'Sidewinder X2', w: 300, d: 300, h: 400, nozMax: 260, bedMax: 100},
  {id: 'genius', brand: 'Artillery', name: 'Genius Pro', w: 220, d: 220, h: 250, nozMax: 260, bedMax: 100},
  {id: 'mk3s', brand: 'Prusa', name: 'i3 MK3S+', w: 250, d: 210, h: 210, nozMax: 280, bedMax: 120, note: 'Sem o G80 (nivelamento de mesa) no início: rode o nivelamento antes, se precisar.'},
  {id: 'mk4', brand: 'Prusa', name: 'MK4', w: 250, d: 210, h: 220, nozMax: 290, bedMax: 120, note: 'Sem o G29 (nivelamento) no início: rode o nivelamento antes, se precisar.'},
  {id: 'sv06', brand: 'Sovol', name: 'SV06', w: 220, d: 220, h: 250, nozMax: 300, bedMax: 100},
  {id: 'custom', brand: 'Outra', name: 'Personalizada (informe as medidas)', w: 220, d: 220, h: 250, nozMax: 300, bedMax: 110, custom: true, note: 'Informe o tamanho da sua mesa. G-code genérico Marlin.'}
];
// Trocador automatico de filamento de cada maquina (acessorio, quase sempre vendido a parte). cores: quantas por unidade.
export const TROCADOR = {bb_a1mini: ['AMS lite', 4], bb_a1: ['AMS lite', 4], bb_p1p: ['AMS', 4], bb_p1s: ['AMS', 4], bb_x1c: ['AMS', 4], bb_h2d: ['AMS', 4], mk3s: ['MMU3', 5], mk4: ['MMU3', 5]};
export const machineById = id => MACHINES.find(m => m.id === id) || MACHINES[0];

// G-code de inicio/fim. Ender-3 V3 SE: o original da Creality (testado). Demais: generico, com a linha de limpeza na frente da mesa.
const V3SE_START = `M220 S100 ;Reset Feedrate
M221 S100 ;Reset Flowrate
M140 S{BED} ;Set final bed temp
G28 ;Home
G92 E0 ;Reset Extruder
G1 Z2.0 F3000 ;Move Z Axis up
M104 S{NOZ} ;Set final nozzle temp
G1 X-2.1 Y20 Z0.28 F5000.0 ;Move to start position
M190 S{BED} ;Wait for bed temp to stabilize
M109 S{NOZ} ;Wait for nozzle temp to stabilize
G1 X-2.1 Y145.0 Z0.28 F1500.0 E15 ;Draw the first line
G1 X-2.4 Y145.0 Z0.28 F5000.0 ;Move to side a little
G1 X-2.4 Y20 Z0.28 F1500.0 E30 ;Draw the second line
G92 E0 ;Reset Extruder
G1 E-1.0000 F1800 ;Retract a bit
G1 Z2.0 F3000 ;Move Z Axis up
G1 E0.0000 F1800`;
const v3seEnd = (inicio, subida) => `G91 ;Relative positionning
G1 E-2 F2700 ;Retract a bit
G1 E-2${inicio ? ` Z${inicio}` : ''} F2400 ;Retract${inicio ? ' and raise Z' : ''}
G1 X5 Y5 F3000 ;Wipe out
${subida ? `G1 Z${subida} ;Raise Z more\n` : ''}G90 ;Absolute positionning
G1 X0 Y220 ;Present print
M106 S0 ;Turn-off fan
M104 S0 ;Turn-off hotend
M140 S0 ;Turn-off bed
M84 X Y E ;Disable all steppers but Z`;

export function gcodeBounds(m, nozzle, bed, area) {
  const r = Math.round;
  // Em milésimos de mm para evitar resíduos de ponto flutuante no G-code.
  const livre = area ? Math.max(0, Math.floor(m.h * 1000) - Math.ceil(area.topo * 1000)) : 10200;
  const inicio = m.id === 'ender3v3se' ? Math.min(200, livre) : 0;
  const subida = Math.min(10000, livre - inicio) / 1000;
  const levantar = subida ? `G1 Z${subida} F3000 ;Raise Z\n` : '';
  const ocupa = (x, len) => area && area.x0 <= x + len + 5 && area.x1 >= x - 5 && area.y0 <= 17 && area.y1 >= 5;
  if (m.bambu) {
    // Marlin-like: serve para imprimir o .gcode puro pelo cartao SD. NAO inclui calibracao de fluxo, limpeza de bico nem AMS do Bambu Studio.
    const len = Math.min(150, m.w - 40);
    return {start: `M220 S100 ;Reset Feedrate
M221 S100 ;Reset Flowrate
M140 S${r(bed)} ;Set bed temp
M104 S140 ;Pre-heat nozzle for homing
G28 ;Home all axes
M190 S${r(bed)} ;Wait for bed
M104 S${r(nozzle)} ;Set nozzle temp
M109 S${r(nozzle)} ;Wait for nozzle
G90 ;Absolute positioning
M83 ;Relative extrusion
G1 Z2 F3000
${ocupa(20, len) ? '' : `G1 X20 Y10 Z0.3 F6000 ;Move to purge line start
G1 X${20 + len} Y10 Z0.3 F2400 E16 ;Purge line 1
G1 X${20 + len} Y12 Z0.3 F6000 ;Step over
G1 X20 Y12 Z0.3 F2400 E16 ;Purge line 2
`}G92 E0
G1 E-0.8 F1800 ;Retract
G1 Z2 F3000 ;Lift
M82 ;Absolute extrusion
G92 E0`, end: `G91 ;Relative positioning
G1 E-1 F1800 ;Retract
${levantar}G90 ;Absolute positioning
G1 X${m.w - 10} Y${m.d - 10} F6000 ;Present print
M106 S0 ;Fan off
M104 S0 ;Hotend off
M140 S0 ;Bed off
M84 ;Disable steppers`};
  }
  if (m.id === 'ender3v3se') return {start: V3SE_START.replaceAll('{BED}', r(bed)).replaceAll('{NOZ}', r(nozzle)), end: v3seEnd(inicio / 1000, subida)};
  const len = Math.min(150, m.w - 30);
  const start = `M220 S100 ;Reset Feedrate
M221 S100 ;Reset Flowrate
M140 S${r(bed)} ;Set bed temp
M104 S150 ;Pre-heat nozzle (no ooze while homing)
G28 ;Home all axes
G90 ;Absolute positioning
M83 ;Relative extrusion
M190 S${r(bed)} ;Wait for bed
M109 S${r(nozzle)} ;Wait for nozzle
G1 Z2 F3000
${ocupa(10, len) ? '' : `G1 X10 Y10 Z0.3 F5000 ;Move to purge line start
G1 X${10 + len} Y10 Z0.3 F1500 E15 ;Purge line 1
G1 X${10 + len} Y12 Z0.3 F5000 ;Step over
G1 X10 Y12 Z0.3 F1500 E15 ;Purge line 2
`}G92 E0
G1 E-1 F1800 ;Retract
G1 Z2 F3000 ;Lift
M82 ;Absolute extrusion
G92 E0`;
  const end = `G91 ;Relative positioning
G1 E-2 F2700 ;Retract
${levantar}G90 ;Absolute positioning
G1 X0 Y${m.d} F3000 ;Present print
M106 S0 ;Fan off
M104 S0 ;Hotend off
M140 S0 ;Bed off
M84 X Y E ;Disable steppers except Z`;
  return {start, end};
}

// Nome de arquivo "ideal" para o cartao SD / app da impressora: so ASCII, sem espacos, curto.
// Marlin antigo (Ender-3/Pro, Ender-5, CR-10, i3 Mega) so mostra bem nomes curtos (8 caracteres).
// (Regra pratica minha, nao testada em cada maquina: se a sua mostrar o nome cortado, use o G-code curto.)
const OLD_MARLIN = new Set(['ender3', 'ender5', 'cr10', 'i3mega']);
export function idealName(m, base, suffix = '') {
  const clean = String(base).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'peca';
  const sfx = suffix ? '_' + suffix : '';
  if (OLD_MARLIN.has(m.id)) return (clean.slice(0, Math.max(3, 8 - sfx.length)) + sfx).slice(0, 8);
  return (clean.slice(0, 24) + sfx).slice(0, 30);
}
