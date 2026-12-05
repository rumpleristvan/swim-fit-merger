import struct
BASE_TYPES={0x00:('B',1),0x01:('b',1),0x02:('B',1),0x83:('h',2),0x84:('H',2),0x85:('i',4),0x86:('I',4),0x07:('s',1),0x88:('f',4),0x89:('d',8),0x0A:('B',1),0x8B:('H',2),0x8C:('I',4),0x0D:('B',1),0x8E:('q',8),0x8F:('Q',8),0x90:('Q',8)}
def crc16(data,crc=0):
    t=[0x0000,0xCC01,0xD801,0x1400,0xF001,0x3C00,0x2800,0xE401,0xA001,0x6C00,0x7800,0xB401,0x5000,0x9C01,0x8801,0x4400]
    for b in data:
        tmp=t[crc&0xF]; crc=(crc>>4)&0x0FFF; crc=crc^tmp^t[b&0xF]
        tmp=t[crc&0xF]; crc=(crc>>4)&0x0FFF; crc=crc^tmp^t[(b>>4)&0xF]
    return crc
def parse(buf):
    hsize=buf[0]; dsize=struct.unpack('<I',buf[4:8])[0]
    header=buf[:hsize]; pos=hsize; end=hsize+dsize
    defs={}; msgs=[]
    while pos<end:
        h=buf[pos]
        if h&0x80: raise Exception('compressed ts header not supported')
        local=h&0x0F
        if h&0x40:
            dev=bool(h&0x20)
            arch=buf[pos+2]; endian='<' if arch==0 else '>'
            gnum=struct.unpack(endian+'H',buf[pos+3:pos+5])[0]; n=buf[pos+5]
            fields=[tuple(buf[pos+6+3*i:pos+9+3*i]) for i in range(n)]
            p=pos+6+3*n; devf=[]
            if dev:
                nd=buf[p]; devf=[tuple(buf[p+1+3*i:p+4+3*i]) for i in range(nd)]; p=p+1+3*nd
            d=dict(kind='def',local=local,arch=arch,endian=endian,gnum=gnum,fields=fields,devfields=devf,raw=buf[pos:p])
            defs[local]=d; msgs.append(d); pos=p
        else:
            d=defs[local]; size=sum(f[1] for f in d['fields'])+sum(f[1] for f in d['devfields'])
            raw=buf[pos:pos+1+size]
            vals={}; off=1
            for num,sz,bt in d['fields']:
                code,w=BASE_TYPES.get(bt,('B',1))
                if code!='s' and sz==w:
                    vals[num]=struct.unpack(d['endian']+code,raw[off:off+sz])[0]
                off+=sz
            msgs.append(dict(kind='data',local=local,gnum=d['gnum'],defn=d,raw=raw,vals=vals)); pos+=1+size
    return header,msgs,buf[end:end+2]
