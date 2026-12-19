import { watch } from "vue";
import { useVueFlow } from "@vue-flow/core";

type Flow = ReturnType<typeof useVueFlow>;
type Registered = { handles?: unknown; icon?: unknown };

/** 这个节点所在的画布（toonflow 给插件留的接口）。只能在节点的 setup 里调用；拿不到时是 undefined，用到的地方都要能没有它 */
export function canvas(): Flow | undefined {
  try {
    return useVueFlow();
  } catch {
    return undefined;
  }
}

/**
 * toonflow 2.0 的一个毛病：拖着一根线松手时弹出的「添加节点」菜单，只认画布里登记的节点类型上的 handles / icon；
 * 而它给每个插件登记的只是一层「懒加载外壳」，外壳上没有这两样 → 菜单永远是「没有可连接的节点」，图标也全是默认的。
 * 这里把真组件（window.toonflowNodes 里登记的）的 handles / icon 补到外壳上，菜单就正常了（画布上的插件都跟着受益）。
 * 只补缺的，不碰宿主文件；toonflow 哪天自己修好了，这里自然什么都不用做。
 */
function lend(flow: { nodeTypes: { value: Record<string, Registered> } } | undefined) {
  const real = (globalThis as { toonflowNodes?: Record<string, Registered> }).toonflowNodes;
  if (!flow || !real) return;
  for (const [type, wrapper] of Object.entries(flow.nodeTypes.value)) {
    const component = type.startsWith("remote-") ? real[type.slice(7)] : undefined;
    if (component?.handles && !wrapper.handles) {
      wrapper.handles = component.handles;
      wrapper.icon = component.icon;
    }
  }
}

/** 这个节点所在的画布：挂载时补一次，之后画布又加载进新插件时再补 */
export function lendHandles(flow: Flow | undefined) {
  lend(flow);
  if (!flow) return;
  watch(flow.nodeTypes, () => lend(flow), { flush: "post" });
}

/**
 * 画布上还没有自己的节点时（正要用这个菜单把它加进来的时候）也得补。
 * toonflow 没给插件留「现在开着哪些画布」的接口，所以在端口上按下鼠标、准备拖线的那一刻，从界面根上一层层找画布，每个都补一遍。
 * 找不到就算了，菜单照旧是 toonflow 自己的样子。
 */
function lendOpenCanvases() {
  try {
    type VNode = { component?: unknown; children?: unknown[]; suspense?: { activeBranch?: unknown } };
    type Inst = { provides?: Record<symbol | string, unknown>; subTree?: VNode };
    const visit = (vnode: VNode | undefined, depth: number): void => {
      if (!vnode || depth > 400) return;
      if (vnode.component) walk(vnode.component as Inst, depth + 1);
      if (Array.isArray(vnode.children)) for (const child of vnode.children) visit(child as VNode, depth + 1); // children 也可能是插槽对象或一段文字，只有数组才是子节点
      visit(vnode.suspense?.activeBranch as VNode | undefined, depth + 1);
    };
    const walk = (inst: Inst | undefined, depth: number): void => {
      if (!inst || depth > 400) return;
      for (const key of Reflect.ownKeys(inst.provides ?? {})) {
        const v = inst.provides![key];
        if (v && typeof v === "object" && "nodeTypes" in v && "nodes" in v) lend(v as never);
      }
      visit(inst.subTree, depth);
    };
    walk((document.querySelector("#app") as { _vnode?: { component?: unknown } } | null)?._vnode?.component as Inst | undefined, 0);
  } catch {
    /* 界面结构跟想的不一样：不补 */
  }
}
document.addEventListener("pointerdown", (e) => {
  const target = e.target as Element | null;
  if (target?.closest?.(".vue-flow__handle")) lendOpenCanvases();
}, true);
