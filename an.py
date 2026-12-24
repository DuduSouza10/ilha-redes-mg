import pefile, capstone, re
pe=pefile.PE(r'C:\Windows\System32\SecurityHealthSystray.exe'); base=pe.OPTIONAL_HEADER.ImageBase
imp={}
for lst in ('DIRECTORY_ENTRY_IMPORT','DIRECTORY_ENTRY_DELAY_IMPORT'):
    for d in getattr(pe,lst,[]):
        for i in d.imports: imp[i.address]=(i.name or b'?').decode()
tx=[s for s in pe.sections if s.Name.startswith(b'.text')][0]
data=pe.get_memory_mapped_image()
def st(a):
    r=a-base
    if not 0<r<len(data)-4: return ''
    b=data[r:r+160]
    m=re.match(rb'(?:[\x20-\x7e]\x00){4,}',b)
    if m: return ' L"'+m[0].decode('utf-16le')+'"'
    return ''
md=capstone.Cs(capstone.CS_ARCH_X86,capstone.CS_MODE_64); md.detail=True; md.skipdata=True
ins=list(md.disasm(tx.get_data(),base+tx.VirtualAddress))
print('imports', sorted(set(imp.values()))[:400])
funs=sorted({e.struct.BeginAddress+base for e in getattr(pe,'DIRECTORY_ENTRY_EXCEPTION',[])})
import bisect
def fun(a): i=bisect.bisect_right(funs,a)-1; return funs[i]
inter={'Shell_NotifyIconW','RegisterClassExW','RegisterClassW','ShellExecuteExW','ShellExecuteW','TrackPopupMenu','TrackPopupMenuEx','DefWindowProcW','ChangeWindowMessageFilterEx','CreateWindowExW','PostQuitMessage','SetWindowLongPtrW'}
quem={}
txt={}
for i in ins:
    s=f'{i.address:x} {i.mnemonic} {i.op_str}'
    if i.id and 'rip' in i.op_str:
        for o in i.operands:
            if o.type==3 and o.mem.base==capstone.x86.X86_REG_RIP:
                t=i.address+i.size+o.mem.disp
                n=imp.get(t); s+=f'   ; {n or hex(t)}{st(t)}'
                if n in inter: quem.setdefault(fun(i.address),set()).add(n)
    txt[i.address]=s
for f,n in sorted(quem.items()):
    fim=funs[bisect.bisect_right(funs,f)] if bisect.bisect_right(funs,f)<len(funs) else f+4000
    L=[txt[a] for a in txt if f<=a<fim]
    print('=====',hex(f),n,len(L))
    for l in L[:420]: print(l)
