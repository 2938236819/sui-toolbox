import { watch } from "vue";
import { useVueFlow } from "@vue-flow/core";

type Flow = ReturnType<typeof useVueFlow>;

/** 这个节点所在的画布（toonflow 给插件留的接口）。只能在节点的 setup 里调用；拿不到时是 undefined，用到的地方都要能没有它 */
export function canvas(): Flow | undefined {
  try {
    return useVueFlow();
  } catch {
    return undefined;
  }
}

type Registered = { handles?: unknown; icon?: unknown };

/**
 * toonflow 2.0 的一个毛病：拖着一根线松手时弹出的「添加节点」菜单，只认画布里登记的节点类型上的 handles / icon；
 * 而它给每个插件登记的只是一层「懒加载外壳」，外壳上没有这两样 → 菜单永远是「没有可连接的节点」，图标也全是默认的。
 * 这里把真组件（window.toonflowNodes 里登记的）的 handles / icon 补到外壳上，菜单就正常了（画布上的插件都跟着受益）。
 * 只补缺的，不碰宿主文件；toonflow 哪天自己修好了，这里自然什么都不用做。
 */
export function lendHandles(flow: Flow | undefined) {
  const real = (globalThis as { toonflowNodes?: Record<string, Registered> }).toonflowNodes;
  if (!flow || !real) return;
  const lend = () => {
    for (const [type, wrapper] of Object.entries(flow.nodeTypes.value) as [string, Registered][]) {
      const component = type.startsWith("remote-") ? real[type.slice(7)] : undefined;
      if (component?.handles && !wrapper.handles) {
        wrapper.handles = component.handles;
        wrapper.icon = component.icon;
      }
    }
  };
  lend();
  watch(flow.nodeTypes, lend, { flush: "post" }); // 后来才加载进画布的插件也要补
}
