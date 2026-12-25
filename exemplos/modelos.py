# blender -b --factory-startup -P modelos.py   -> partes/*.stl (modelos simples do proprio PrintOS, para a pessoa testar)
import bpy, bmesh, math, os
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),"partes")
def limpa():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
def ext(pts,h,z=0,chanfro=0):
    bm=bmesh.new(); f=bm.faces.new([bm.verts.new((x,y,z)) for x,y in pts]); r=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,verts=[v for v in r['geom'] if isinstance(v,bmesh.types.BMVert)],vec=(0,0,h))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); me=bpy.data.meshes.new("m"); bm.to_mesh(me); o=bpy.data.objects.new("o",me); bpy.context.collection.objects.link(o)
    if chanfro: m=o.modifiers.new("b","BEVEL"); m.width=chanfro; m.segments=2; m.limit_method="ANGLE"; m.angle_limit=math.radians(50); aplica(o)
    return o
def aplica(o):
    bpy.context.view_layer.objects.active=o; o.select_set(True)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
def boole(a,b,op):
    m=a.modifiers.new("x","BOOLEAN"); m.operation=op; m.solver="EXACT"; m.object=b; aplica(a); bpy.data.objects.remove(b); return a
def circ(r,n=64,x=0,y=0): return [(x+r*math.cos(2*math.pi*i/n),y+r*math.sin(2*math.pi*i/n)) for i in range(n)]
def ret(w,d,r=0,n=8):
    if not r: return [(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)]
    p=[]
    for k,(sx,sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
        for i in range(n+1): a=math.pi/2*(k+i/n); p.append((sx*(w/2-r)+r*math.cos(a),sy*(d/2-r)+r*math.sin(a)))
    return p
def estrela(R,r,n=5): return [((R if i%2==0 else r)*math.cos(math.pi/2+math.pi*i/n),(R if i%2==0 else r)*math.sin(math.pi/2+math.pi*i/n)) for i in range(2*n)]
def salva(nome,o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.wm.stl_export(filepath=os.path.join(D,nome+".stl"),export_selected_objects=True); limpa()
limpa()
salva("cubo",ext(ret(20,20),20,0,.6))
# suporte de celular: perfil em L deitado, extrudado
perfil=[(0,0),(78,0),(78,12),(72,12),(72,5),(26,5),(40,70),(34.5,71.5),(17,5),(0,5)]
o=ext(perfil,60,0,.8); o.rotation_euler=(math.pi/2,0,0); bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.transform_apply(); salva("suporte",o)
# chaveiro: base com argola + estrela por cima
b=ext(circ(20,96),3,0,.5); a=ext(circ(6,48,0,22),3,0,.5); boole(b,a,"UNION"); boole(b,ext(circ(2.8,40,0,23),9,-3),"DIFFERENCE"); salva("chaveiro-base",b)
salva("chaveiro-estrela",ext(estrela(14,6),1.2,3))
# caixa com tampa de encaixar (folga de 0,2 mm por lado)
c=ext(ret(60,40,6),28,0); boole(c,ext(ret(55,35,3.5),40,2.5),"DIFFERENCE"); salva("caixa",c)
t=ext(ret(60,40,6),3,0); boole(t,ext(ret(54.6,34.6,3.3),4,2.9),"UNION"); boole(t,ext(ret(50,30,2),9,3),"DIFFERENCE"); salva("tampa",t)
# foguete: o mesmo exemplo do Cinema, mais leve
E=r"C:/PrintOS-Cinema-dev/online/exemplo/"
for n in ("motor","corpo","ponta","vidro"):
    bpy.ops.wm.stl_import(filepath=E+"foguete-"+n+".stl"); o=bpy.context.view_layer.objects.active; tri=len(o.data.polygons)
    if tri>4000: m=o.modifiers.new("d","DECIMATE"); m.ratio=4000/tri; aplica(o)
    salva("foguete-"+n,o)
