import { isShortLandscape, MEDIA_QUERIES } from './breakpoints.js';
import { desktopFan, shouldUseDesktopFan } from './hand-model.js';
import { tableLayoutProfile } from './table-layout.js';

export function captureHand(hand) {
  if (!hand) return null;
  return { hidden:hand.offsetParent===null,expanded:hand.classList.contains('hand-grid'),focus:hand.contains(document.activeElement) ? document.activeElement.dataset.card : null,
    cards:new Map([...hand.querySelectorAll('[data-card]')].map(node=>[node.dataset.card,{node,rect:node.getBoundingClientRect()}])) };
}

// Keep card nodes keyed by their actual card IDs, including identical special
// faces. Rendering a new permission-filtered view never changes card identity.
export class HandMotion {
  constructor(onInspect, {retainNodes = true, bindEvents = true} = {}) { this.retainNodes=retainNodes;this.bindEvents=bindEvents;this.onInspect=onInspect;this.animations=new Map();this.hovered=null; }
  attach(hand, previous, selected) {
    const newHand = hand !== this.hand;
    if (newHand) {
      this.observer?.disconnect();
      if (this.bindEvents) this.hand?.removeEventListener('scroll', this.updateScroll);
    }
    for (const animation of this.animations.values()) animation.cancel();
    this.animations.clear();
    this.hand = hand;
    this.selected = selected;
    if (!hand) {
      this.nodes = [];
      this.observer = this.updateScroll = this.hovered = null;
      this.canHover = this.fan = false;
      return;
    }
    const next=[...hand.querySelectorAll('[data-card]')];
    // React owns element identity; in that mode previous supplies FLIP rectangles only.
    for(const placeholder of this.retainNodes ? next : []) {
      const old=previous?.cards.get(placeholder.dataset.card)?.node;if(!old || old===placeholder)continue;
      for(const attribute of [...old.attributes])old.removeAttribute(attribute.name);
      for(const attribute of placeholder.attributes)old.setAttribute(attribute.name,attribute.value);
      old.innerHTML=placeholder.innerHTML;placeholder.replaceWith(old);
    }
    this.nodes=[...hand.querySelectorAll('[data-card]')];
    if (newHand) {
      this.updateScroll = () => {
        const strip = !this.fan && !hand.classList.contains('hand-grid');
        hand.dataset.scrollBefore = String(strip && hand.scrollLeft > 1);
        hand.dataset.scrollAfter = String(strip && hand.scrollLeft + hand.clientWidth < hand.scrollWidth - 1);
      };
      if (this.bindEvents) hand.addEventListener('scroll', this.updateScroll, {passive:true});
    }
    if(!this.nodes.some(node=>node.dataset.card===this.hovered))this.hovered=null;
    this.layout();
    const reduce=matchMedia('(prefers-reduced-motion:reduce)').matches;
    if(previous && !previous.hidden && !reduce && previous.expanded===hand.classList.contains('hand-grid')) {
      const retained = this.nodes.filter(node => previous.cards.has(node.dataset.card));
      for (const node of retained) node.style.transition = 'none';
      const positions = retained.map(node => {
        const was = previous.cards.get(node.dataset.card).rect;
        const now = node.getBoundingClientRect();
        return { node, dx: was.left - now.left, dy: was.top - now.top, translate: getComputedStyle(node).translate };
      });
      for (const { node, dx, dy, translate } of positions) {
        node.style.transition='';
        if(Math.abs(dx)+Math.abs(dy)>1) {
          const base=translate==='none' ? [0,0] : translate.split(' ').map(parseFloat);
          const animation=node.animate([{translate:`${dx+(base[0]||0)}px ${dy+(base[1]||0)}px`},{translate:`${base[0]||0}px ${base[1]||0}px`}],{duration:260,easing:'cubic-bezier(.2,.8,.2,1)'});
          this.animations.set(node.dataset.card,animation);
          animation.onfinish=()=>this.animations.delete(node.dataset.card);
        }
      }
    }
    if (this.bindEvents) {
      for(const node of this.nodes) {
        node.onpointerenter=event=>{if(this.canHover && event.pointerType==='mouse')this.inspect(node.dataset.card);};
        node.onpointerleave=null;
        node.onfocus=()=>{if(this.canHover)this.inspect(node.dataset.card);};
        node.onblur=()=>{if(this.canHover)this.inspect(null);};
      }
      hand.onpointerleave=event=>{if(this.canHover && event.pointerType==='mouse')this.inspect(null);};
    }
    this.onInspect(this.canHover && !this.fan ? this.hovered : null);
    if (newHand) {
      this.observer = new ResizeObserver(() => this.layout());
      this.observer.observe(hand);
    }
    if (previous?.focus && document.activeElement?.dataset.card !== previous.focus) {
      this.nodes.find(node=>node.dataset.card===previous.focus)?.focus({preventScroll:true});
    }
  }
  inspect(id) { this.hovered=id;this.layout();this.onInspect(this.fan ? null : id); }
  layout() {
    if(!this.hand)return;
    const hand = this.hand;
    this.landscape = isShortLandscape(window.innerWidth, window.innerHeight);
    const desktop = !this.landscape && matchMedia(MEDIA_QUERIES.desktop).matches;
    const fanLandscape = tableLayoutProfile(window.innerWidth, window.innerHeight).landscape;
    const finePointer = matchMedia('(pointer:fine)').matches;
    this.canHover = finePointer && matchMedia('(hover:hover)').matches && (desktop || this.landscape);
    const fanEnabled = shouldUseDesktopFan({count:this.nodes.length, width:hand.clientWidth, desktop,
      landscape:this.landscape, fanLandscape, finePointer, expanded:hand.classList.contains('hand-grid')});
    if (this.fan && !fanEnabled) {
      hand.style.removeProperty('--fan-card-width');
      for (const node of this.nodes) {
        node.style.zIndex = '';
        node.classList.remove('hovered');
        for (const name of ['--fan-x','--fan-y','--hand-angle','--hand-push','--hand-lift']) node.style.removeProperty(name);
      }
    }
    const changed = this.fan !== fanEnabled;
    this.fan = fanEnabled;
    hand.classList.toggle('desktop-fan', this.fan);
    this.updateScroll();
    if (changed) this.onInspect(this.canHover && !this.fan ? this.hovered : null);
    if (!this.fan) return;
    const inspected=this.nodes.findIndex(node=>node.dataset.card===this.hovered);
    const selected=this.nodes.findIndex(node=>node.dataset.card===this.selected);
    const fan=desktopFan(this.nodes.length,this.hand.clientWidth,inspected,selected,fanLandscape);
    const set = (node,name,value) => { if(node.style.getPropertyValue(name)!==value)node.style.setProperty(name,value); };
    set(this.hand,'--fan-card-width',`${fan.cardWidth}px`);
    this.nodes.forEach((node,i)=>{
      const pose=fan.poses[i];
      set(node,'--fan-x',`${pose.x}px`);set(node,'--fan-y',`${pose.y}px`);
      set(node,'--hand-angle',`${pose.angle}deg`);set(node,'--hand-push',`${pose.push}px`);
      const lift = pose.lift || (node.classList.contains('playable') ? -8 : 0);
      set(node,'--hand-lift',`${lift}px`);if(node.style.zIndex!==String(pose.z))node.style.zIndex=String(pose.z);
      node.classList.toggle('hovered',node.dataset.card===this.hovered);
    });
  }
}
