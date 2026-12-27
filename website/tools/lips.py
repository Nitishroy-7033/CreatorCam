from PIL import Image, ImageFilter
import numpy as np, sys
src,out=sys.argv[1],sys.argv[2]
im=Image.open(src).convert('RGBA');a=np.asarray(im).astype(float)
r,g,b=a[...,0],a[...,1],a[...,2]
# lips are pink: blue well above what skin has, red far above green
m=((r-g)>70)&((b-g)>-12)&(r>110)
box=np.zeros_like(m);box[472:584,335:518]=1;m&=box
# tongue is inside the mouth: lighter, less saturated
tongue=np.zeros_like(m);
yy,xx=np.mgrid[0:a.shape[0],0:a.shape[1]]
tongue=(((xx-432)/42)**2+((yy-556)/16)**2<1)&(yy<566)&(g>112)
m&=~tongue
M=Image.fromarray((m*255).astype('uint8')).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.1))
mk=np.asarray(M).astype(float)/255
lum=(r*.35+g*.35+b*.3);hi=np.percentile(lum[m],92);sh=np.clip(lum/hi,0,1.25)
nude=np.stack([198*sh,122*sh,98*sh],-1)
bare=a.copy();bare[...,:3]=a[...,:3]*(1-mk[...,None])+np.clip(nude,0,255)*mk[...,None]
Image.fromarray(bare.clip(0,255).astype('uint8')).save(out+'/maya-bare.webp',quality=86)
s=np.clip(sh*.8*255,0,255)
Image.fromarray(np.dstack([s,s,s,mk*255]).astype('uint8')).crop((320,460,530,595)).save(out+'/maya-lips.webp',quality=90)
Image.fromarray(bare.clip(0,255).astype('uint8')).crop((310,450,550,600)).resize((960,600)).save(sys.argv[3])
print(m.sum())
