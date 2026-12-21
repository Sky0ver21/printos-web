import {CuraWASM} from 'cura-wasm';
import {resolveDefinition} from 'cura-wasm-definitions';
const out = m => { document.body.insertAdjacentHTML('beforeend', '<pre>' + m + '</pre>'); };
const GLOBAL = new Set(['machine_width','machine_depth','machine_height','layer_height','adhesion_type','machine_center_is_zero']);
const run = async (sup) => {
  const ov = (key, value) => ({scope: GLOBAL.has(key) ? 'g' : 'e0', key, value});
  const ovs = [ov('layer_height', 0.2), ov('wall_line_count', 2), ov('infill_line_distance', 8), ov('infill_sparse_density', 10),
    ov('material_print_temperature', 220), ov('material_bed_temperature', 85), ov('speed_wall_0', 60), ov('speed_wall_x', 120), ov('speed_infill', 150), ov('speed_print', 120),
    ov('machine_width', 220), ov('machine_depth', 220)];
  if (sup) ovs.push(ov('support_enable', true), ov('support_angle', 50), ov('support_type', 'everywhere'), ov('support_pattern', 'zigzag'),
    ov('support_line_distance', 2.7), ov('support_infill_rate', 15), ov('support_xy_distance', 0.8), ov('support_z_distance', 0.2));
  const slicer = new CuraWASM({definition: resolveDefinition('creality_ender3'), overrides: ovs, transfer: false, verbose: false});
  const stl = await (await fetch('test.stl')).arrayBuffer();
  const t = performance.now();
  const {gcode, metadata} = await slicer.slice(stl, 'stl');
  const txt = new TextDecoder().decode(new Uint8Array(gcode));
  const nsup = (txt.match(/^;TYPE:SUPPORT$/mg) || []).length;
  out((sup ? 'COM suporte' : 'SEM suporte') + ': ' + ((performance.now() - t) / 1000).toFixed(1) + 's; ' + gcode.byteLength + ' bytes; blocos SUPPORT=' + nsup + '; ' + JSON.stringify(metadata));
};
(async () => { try { await run(false); await run(true); document.title = 'DONE'; } catch (e) { out('ERRO ' + (e && e.stack || e)); document.title = 'ERRO'; } })();
