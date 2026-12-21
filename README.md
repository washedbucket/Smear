# Smear

[English](#smear) · [Türkçe](#türkçe) · [Español](#español) · [Русский](#русский) · [中文](#中文) · [日本語](#日本語)

Fine-grained reactive UI library. A signal change patches exactly the Nrl node or property that reads it: no virtual DOM, no re-render, no browser DOM, no HTML or CSS, no build step, no runtime dependencies.

Smear renders to [Nrl](../Nrl), Cascade's native rendering library. Your code builds an element tree (`div`, `row`, `column`, `text`, `input`, `button`, ...), styles it with Nrl's builder properties (`padding`, `gap`, `background`, `hoverBackground`, ...) and handles Nrl's events. Smear keeps a retained tree and sends node-level patches (create, set, insert, remove, listen) to a bridge.

> Nrl does not expose a node-level API to JS yet. Until it does, Smear runs against its own in-memory host (tests, snapshots, headless) and the bridge contract.

## Quick start

```js
import { signal, computed, mount, column, row, text, button, input, each, when, bind } from "smearjs";

function Counter() {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const name = signal("");
  return column({ padding: 16, gap: 8, background: "#f6f8fa" },
    text({ size: 20, bold: true }, () => `Count ${count()} (x2 = ${double()})`),
    row({ gap: 8 },
      button({ padding: [6, 12], background: "#2f6feb", hoverBackground: "#1f5fd8", radius: 6, onClick: () => count.set((n) => n + 1) },
        text({ color: "#fff" }, "Add")),
    ),
    input({ "bind:value": name, placeholder: "Your name" }),
    when(() => name() !== "", () => text(() => `Hello ${name()}`)),
  );
}

const app = mount(Counter, { host });
```

`count()` inside `text(...)` is the only thing that re-runs when `count` changes: one `["s", id, "content", "Count 1 ..."]` op. Nothing else is touched.

## Elements and props

`div`, `row`, `column`, `stack`, `grid`, `text`, `button`, `input`, `textarea`, `image`, `icon`, `checkbox`, `switch_`, `slider`, `radio`, `select`, `tabs`, `dialog`, `list` map one to one onto Nrl's elements and widgets. Call them as `column(props, ...children)` or `column(...children)`, or `h("column", props, ...children)`; JSX works through `smearjs/jsx-runtime` (`jsxImportSource: "smearjs"`, intrinsic names are the element names above).

Every prop accepts a plain value or a function. A function (a signal, a `computed`, an arrow) makes the prop reactive and patches only that prop.

| Group | Props |
|---|---|
| Layout | `direction`, `columns`, `span`, `padding`, `margin`, `gap`, `grow`, `noShrink`, `width`, `height`, `size`, `fill`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `alignItems`, `alignSelf`, `justify`, `absolute`, `fixed` |
| Look | `background`, `hoverBackground`, `pressBackground`, `radius`, `border`, `focusBorder`, `shadow`, `opacity`, `clip`, `scroll`, `pointer`, `layer`, `transition`, `appear` |
| Semantics | `role`, `label`, `tooltip`, `checked`, `selected`, `modal`, `focusable`, `key` |
| Text | `content`, `size`, `color`, `bold` |
| Widgets | `value`, `placeholder`, `rows`, `look`, `caption`, `title`, `titles`, `options`, `min`, `max`, `rowHeight`, `src`, `path`, `stroke`, `viewbox` |
| Events | `onClick`, `onHover`, `onDrag`, `onKey`, `onPinch`, `onValue`, `onChange`, `onSubmit`, `onToggle`, `onSelect`, `onDismiss` |
| Smear | `style` (object of the props above), `ref`, `use`, `outro`, `bind:*` |

Values: colors are `"#rgb"`, `"#rrggbb"`, `"#rrggbbaa"`, `rgb()`, `rgba()`, `0xRRGGBB` or `[r, g, b, a]`; lengths are px numbers, `"50%"` or `"auto"`; edges are `8`, `[vertical, horizontal]` or `[t, r, b, l]`; `transition` is `{ duration, delay, curve }` with curves `linear`, `easeIn`, `easeOut`, `easeInOut`, `back`, `[x1,y1,x2,y2]` or `{ spring }`, run by Nrl's animation layer.

Unknown props and wrong values warn once in dev (`setDev(false)` or `NODE_ENV=production` silences them; `onWarn(fn)` redirects them). There is no `class`, `id` or `style` string.

## Reactivity

`signal`, `computed` (derived signals), `effect`, `batch`, `untrack`, `selector`, `store` (deep reactive object), `resource` (async with states), `createRoot`, `onCleanup`.

`watch(fn)` is an effect whose return value is its cleanup. `onMount(fn)` runs after the tree is built, `onDestroy` is `onCleanup`, `tick()` resolves after pending updates.

Context: `createContext`, `provide(ctx, value, () => ...)`, `useContext`.

Stores with the Svelte contract: `writable`, `readable`, `derived`, `get`; `fromStore(store)` gives a signal that unsubscribes with its owner, `toStore(signal)` the other way.

## Components, props, children, slots

A component is a function `(props) => child`. Children arrive as `props.children`; named slots and snippets are function props.

```js
const Panel = (props) => column({ gap: 4 }, slot(props.header, "Title"), slot(props.children));
h(Panel, { header: (t) => text({ bold: true }, t) }, text("body"));
```

`slot(value, ...args)` calls a function slot or passes a value through, `mergeProps(defaults, props)` and `splitProps(props, keys)` keep props lazy.

## Bindings, actions, refs

`"bind:value": sig` (or `value: bind(sig)`) binds two ways for `input`, `textarea`, `slider` (`value`), `checkbox` (`checked`), `switch_` (`on`), `select`, `tabs` (`selected`) and `radio` (`group` plus `value`).

`use: [action, param]` runs `action(node, param)` once; if it returns a function or `{ update, destroy }`, Smear calls it on param changes (when `param` is a signal) and when the node's owner is disposed. `ref: signal` or `ref: fn` receives the node.

## Control flow

| | |
|---|---|
| `when(test, then, otherwise)` | re-renders only when truthiness changes |
| `match(source, cases, fallback)` | cases as an object or `[[test, render]]` |
| `each(list, key, (item, index) => ..., fallback)` | keyed; `item` and `index` are signals, rows are reused, moved and disposed individually |
| `awaitBlock(promise, { pending, then, catch })` | |
| `errorBoundary(render, (error, retry) => ...)` | catches render errors and errors in later effects |
| `suspense(render, fallback)` | shows `fallback` while `resource`s inside load |
| `portal(render, props)` | paints on its own layer above everything, unclipped |
| `transition(render, spec)` | `appear` and `outro` animation through Nrl transitions |

## Animation

Props: `transition: { duration, curve }` and `appear` are Nrl's own animation layer; position, size, opacity and solid background ease natively. `outro` keeps a node alive, fades it and removes it afterwards.

JS-driven: `tween(source, { duration, curve })` and `spring(source, { stiffness, damping })` return animated signals, `curves` has the easing functions, `setClock` / `manualClock` replace the frame source (Nrl's frame ticks, tests).

## Backends and snapshots

```js
import { mountNrl, renderSnapshot, renderPixmap, dump } from "smearjs";

mountNrl(App, bridge);                   // bridge: { apply(opsJson), onEvent(fn) }
const snap = renderSnapshot(App);        // { tree, ops, host, dispose }: SSR-equivalent, plain JSON
await renderPixmap(App, { width: 800, height: 600, renderer });  // renderer = Nrl headless pixmap (not exposed yet)
dump(snap.host);                         // text outline of the tree
```

The op stream is `["c", id, kind]`, `["s", id, prop, value]`, `["i", parentId, id, beforeId|0]` (also moves), `["r", id]`, `["l", id, event, 1|0]`. `host.dispatch(id, event, ...args)` is the way back.

## Modules

| Import | Contents |
|---|---|
| `smearjs` | everything above |
| `smearjs/jsx-runtime`, `smearjs/jsx-dev-runtime` | JSX |
| `smearjs/router` | in-memory router: `createRouter(routes, { initial, notFound })`, `navigate`, `back`, `forward`, `view`, `params`, `query`, `isActive`, `link` |
| `smearjs/lazy` | `lazy(() => import(...))`, `idle`, `preloadWhenIdle`, `loadFeature` |
| `smearjs/compiler` | build-time precompilation for Nrl elements, dependency graph, image sizing, precompression |
| `smearjs/hmr` | hot component replacement |
| `smearjs/lwlaf` | LwLaF bridge (`invoke`, `command`, `event`) |
| `smearjs/scheduler`, `/worker`, `/network`, `/service-worker`, `/json` | priorities and idle work, workers, request engine, service worker helpers, JSON tools |

Types ship as `.d.ts` next to the sources.

## Compiler

`smearjs/compiler` (`compile(code, options)` or `smear()` as a Vite/Rollup plugin) rewrites calls to `h("kind", ...)`, the element factories and the JSX runtime into `elementCompiled(kind, staticProps, dynamicProps, children)`:

- static props are normalized once at build time (colors to RGBA, edges to four values, lengths, curves) and hoisted into frozen shared objects, so nothing is parsed or validated at runtime for them;
- literal text children fold into `content`;
- unknown props and bad values become build-time warnings with `file:line:col`;
- `image` elements with a local literal `src` get `width` and `height` from the file header;
- `analyze` and `plan` build the module graph (imports, lazy and dynamic chunks, image `src` assets, `fetch` endpoints) and a prioritized loading plan.

The compiler is optional; output behaves the same as the uncompiled source.

## Rules of the code base

JavaScript only, no runtime dependencies, no `eval` or `new Function`, no comments except `// shortcut:` notes.

## Plain HTML-style UI

`h("div", { className, style: { padding: "8px 16px", display: "flex", gap: 8 } }, ...)` and JSX `<div style={...}>` work without changes. HTML tags (`div span p h1-h6 a ul li button input textarea img select ...`) map to Nrl elements, CSS declarations (object, kebab or camel, or a `style` string) map to Nrl props, and `onClick/onInput/onChange` handlers get a `{ target: { value, checked }, value }` event. `className`, `id`, `href` and similar are dropped; CSS with no Nrl equivalent (`position`, `font-family`, ...) warns in dev. `htmlToNrl(tag, props)` and `cssToNrl(style)` expose the translation. The build-time compiler does not rewrite HTML tags (they translate at runtime); use Nrl kinds for the compiled fast path.

## Existing web frontends (`smearjs/web`)

`runWeb({ html, readFile, execute })` runs a classic DOM page (HTML, `<style>`/`<link>` CSS, `<script>`) against a DOM shim whose tree is committed to the Nrl op stream: `document.createElement`, `querySelector(All)`, `classList`, `style`, `dataset`, `innerHTML`, `addEventListener` with bubbling, `localStorage`, `matchMedia` and observer stubs. Stylesheets are parsed and matched (tag/class/id/attribute/combinators, `:hover`/`:active`/`:focus`, `var()`, `@media`), then mapped to Nrl props; `:hover` background becomes `hoverBackground`. `smearjs/web/node` adds `loadFrontend("index.html")` and a CLI: `node src/web/node.js frontend/index.html out.json` writes the initial Nrl tree. Feed the returned `host` to `connectNrl` for the native side. `position: absolute/fixed`, `linear-gradient`, `calc()`/`min()`/`clamp()` (not percent mixed with px), `color-mix()`, `::before`/`::after`, fonts and text styles, focus/pointer/scroll/wheel events and layout reads (`getBoundingClientRect`, fed by the native side) are supported; canvas, video, transforms and animations are not. `createBridge` (`smearjs/web/bridge`) and `node src/web/serve.js <config.mjs>` run a page's logic as a JSON-lines host for a native renderer; protocol and the Nrl API it needs: `ports/cascade/NATIVE.md`.

---

## Türkçe

### Smear

İnce taneli reaktif UI kütüphanesi. Bir sinyal değiştiğinde yalnızca onu okuyan Nrl düğümü veya özelliği yamalanır: sanal DOM yok, yeniden render yok, tarayıcı DOM'u yok, HTML veya CSS yok, derleme adımı yok, çalışma zamanı bağımlılığı yok.

Smear, Cascade'in yerel çizim kütüphanesi olan [Nrl](../Nrl) üzerine render eder. Kodunuz bir element ağacı kurar (`div`, `row`, `column`, `text`, `input`, `button`, ...), bunları Nrl'nin yapıcı özellikleriyle (`padding`, `gap`, `background`, `hoverBackground`, ...) biçimlendirir ve Nrl'nin olaylarını işler. Smear, tutulan bir ağaç tutar ve bir köprüye düğüm düzeyinde yamalar (oluşturma, ayarlama, ekleme, kaldırma, dinleme) gönderir.

> Nrl henüz JS'e düğüm düzeyinde bir API sunmuyor. Bu gerçekleşene kadar Smear, kendi bellek içi ana bilgisayarında (testler, anlık görüntüler, başsız) ve köprü sözleşmesiyle çalışır.

### Hızlı başlangıç

```js
import { signal, computed, mount, column, row, text, button, input, each, when, bind } from "smearjs";

function Counter() {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const name = signal("");
  return column({ padding: 16, gap: 8, background: "#f6f8fa" },
    text({ size: 20, bold: true }, () => `Count ${count()} (x2 = ${double()})`),
    row({ gap: 8 },
      button({ padding: [6, 12], background: "#2f6feb", hoverBackground: "#1f5fd8", radius: 6, onClick: () => count.set((n) => n + 1) },
        text({ color: "#fff" }, "Add")),
    ),
    input({ "bind:value": name, placeholder: "Your name" }),
    when(() => name() !== "", () => text(() => `Hello ${name()}`)),
  );
}

const app = mount(Counter, { host });
```

`text(...)` içindeki `count()`, `count` değiştiğinde yeniden çalışan tek şeydir: tek bir `["s", id, "content", "Count 1 ..."]` işlemi. Başka hiçbir şeye dokunulmaz.

### Öğeler ve özellikler

`div`, `row`, `column`, `stack`, `grid`, `text`, `button`, `input`, `textarea`, `image`, `icon`, `checkbox`, `switch_`, `slider`, `radio`, `select`, `tabs`, `dialog`, `list`, Nrl'nin öğe ve bileşenlerine birebir karşılık gelir. Bunları `column(props, ...children)` veya `column(...children)` biçiminde ya da `h("column", props, ...children)` ile çağırın; JSX, `smearjs/jsx-runtime` üzerinden çalışır (`jsxImportSource: "smearjs"`, yerleşik adlar yukarıdaki öğe adlarıdır).

Her özellik düz bir değer veya bir fonksiyon kabul eder. Bir fonksiyon (bir sinyal, bir `computed` veya bir ok fonksiyonu) özelliği reaktif yapar ve yalnızca o özelliği yamalar.

| Grup | Özellikler |
|---|---|
| Yerleşim | `direction`, `columns`, `span`, `padding`, `margin`, `gap`, `grow`, `noShrink`, `width`, `height`, `size`, `fill`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `alignItems`, `alignSelf`, `justify`, `absolute`, `fixed` |
| Görünüm | `background`, `hoverBackground`, `pressBackground`, `radius`, `border`, `focusBorder`, `shadow`, `opacity`, `clip`, `scroll`, `pointer`, `layer`, `transition`, `appear` |
| Anlam | `role`, `label`, `tooltip`, `checked`, `selected`, `modal`, `focusable`, `key` |
| Metin | `content`, `size`, `color`, `bold` |
| Bileşenler | `value`, `placeholder`, `rows`, `look`, `caption`, `title`, `titles`, `options`, `min`, `max`, `rowHeight`, `src`, `path`, `stroke`, `viewbox` |
| Olaylar | `onClick`, `onHover`, `onDrag`, `onKey`, `onPinch`, `onValue`, `onChange`, `onSubmit`, `onToggle`, `onSelect`, `onDismiss` |
| Smear | `style` (yukarıdaki özelliklerden oluşan bir nesne), `ref`, `use`, `outro`, `bind:*` |

Değerler: renkler `"#rgb"`, `"#rrggbb"`, `"#rrggbbaa"`, `rgb()`, `rgba()`, `0xRRGGBB` veya `[r, g, b, a]` olabilir; uzunluklar px sayıları, `"50%"` veya `"auto"`; kenarlar `8`, `[vertical, horizontal]` veya `[t, r, b, l]`; `transition`, `{ duration, delay, curve }` biçimindedir ve eğriler `linear`, `easeIn`, `easeOut`, `easeInOut`, `back`, `[x1,y1,x2,y2]` veya `{ spring }` olabilir; Nrl'nin animasyon katmanı tarafından çalıştırılır.

Bilinmeyen özellikler ve hatalı değerler geliştirme modunda bir kez uyarı verir (`setDev(false)` veya `NODE_ENV=production` bunları susturur; `onWarn(fn)` uyarıları yönlendirir). `class`, `id` veya `style` dizgisi yoktur.

### Reaktivite

`signal`, `computed` (türetilmiş sinyaller), `effect`, `batch`, `untrack`, `selector`, `store` (derin reaktif nesne), `resource` (durumlu asenkron), `createRoot`, `onCleanup`.

`watch(fn)`, dönüş değeri temizleme işlevi olan bir efekttir. `onMount(fn)` ağaç kurulduktan sonra çalışır, `onDestroy`, `onCleanup` ile aynıdır, `tick()` bekleyen güncellemelerden sonra çözülür.

Bağlam: `createContext`, `provide(ctx, value, () => ...)`, `useContext`.

Svelte sözleşmesine sahip depolar: `writable`, `readable`, `derived`, `get`; `fromStore(store)` sahibiyle birlikte aboneliği sonlanan bir sinyal verir, `toStore(signal)` ise tersini yapar.

### Bileşenler, özellikler, çocuklar, slot'lar

Bir bileşen `(props) => child` biçiminde bir fonksiyondur. Çocuklar `props.children` olarak gelir; adlandırılmış slot'lar ve snippet'ler fonksiyon özellikleridir.

```js
const Panel = (props) => column({ gap: 4 }, slot(props.header, "Title"), slot(props.children));
h(Panel, { header: (t) => text({ bold: true }, t) }, text("body"));
```

`slot(value, ...args)` bir fonksiyon slot'unu çağırır veya bir değeri olduğu gibi geçirir; `mergeProps(defaults, props)` ve `splitProps(props, keys)` özellikleri tembel tutar.

### Bağlamalar, eylemler, referanslar

`"bind:value": sig` (veya `value: bind(sig)`), `input`, `textarea`, `slider` (`value`), `checkbox` (`checked`), `switch_` (`on`), `select`, `tabs` (`selected`) ve `radio` (`group` ile birlikte `value`) için iki yönlü bağlama yapar.

`use: [action, param]`, `action(node, param)` işlevini bir kez çalıştırır; bu işlev bir fonksiyon veya `{ update, destroy }` döndürürse, Smear onu özellik değiştiğinde (`param` bir sinyalse) ve düğümün sahibi yok edildiğinde çağırır. `ref: signal` veya `ref: fn`, düğümü alır.

### Akış kontrolü

| | |
|---|---|
| `when(test, then, otherwise)` | yalnızca doğruluk değeri değiştiğinde yeniden render eder |
| `match(source, cases, fallback)` | durumlar bir nesne veya `[[test, render]]` olarak verilir |
| `each(list, key, (item, index) => ..., fallback)` | anahtarlı; `item` ve `index` sinyallerdir, satırlar yeniden kullanılır, taşınır ve tek tek yok edilir |
| `awaitBlock(promise, { pending, then, catch })` | |
| `errorBoundary(render, (error, retry) => ...)` | render hatalarını ve sonraki efektlerdeki hataları yakalar |
| `suspense(render, fallback)` | içindeki `resource`lar yüklenirken `fallback` gösterir |
| `portal(render, props)` | kendi katmanında, her şeyin üstünde, kırpılmadan çizer |
| `transition(render, spec)` | Nrl geçişleriyle `appear` ve `outro` animasyonu |

### Animasyon

Özellikler: `transition: { duration, curve }` ve `appear` Nrl'nin kendi animasyon katmanındadır; konum, boyut, opaklık ve düz arka plan yerel olarak yumuşatılır. `outro`, düğümü canlı tutar, soldurur ve sonra kaldırır.

JS tarafından yönetilen: `tween(source, { duration, curve })` ve `spring(source, { stiffness, damping })` animasyonlu sinyaller döndürür; `curves` yumuşatma işlevlerini içerir; `setClock` / `manualClock` kare kaynağını değiştirir (Nrl'nin kare tikleri, testler).

### Arka uçlar ve anlık görüntüler

```js
import { mountNrl, renderSnapshot, renderPixmap, dump } from "smearjs";

mountNrl(App, bridge);                   // bridge: { apply(opsJson), onEvent(fn) }
const snap = renderSnapshot(App);        // { tree, ops, host, dispose }: SSR-equivalent, plain JSON
await renderPixmap(App, { width: 800, height: 600, renderer });  // renderer = Nrl headless pixmap (not exposed yet)
dump(snap.host);                         // text outline of the tree
```

İşlem akışı `["c", id, kind]`, `["s", id, prop, value]`, `["i", parentId, id, beforeId|0]` (taşımalar dahil), `["r", id]`, `["l", id, event, 1|0]` biçimindedir. Geri yönde iletişim için `host.dispatch(id, event, ...args)` kullanılır.

### Modüller

| İçe aktarma | İçerik |
|---|---|
| `smearjs` | yukarıdaki her şey |
| `smearjs/jsx-runtime`, `smearjs/jsx-dev-runtime` | JSX |
| `smearjs/router` | bellek içi yönlendirici: `createRouter(routes, { initial, notFound })`, `navigate`, `back`, `forward`, `view`, `params`, `query`, `isActive`, `link` |
| `smearjs/lazy` | `lazy(() => import(...))`, `idle`, `preloadWhenIdle`, `loadFeature` |
| `smearjs/compiler` | Nrl öğeleri için derleme zamanı önceden derleme, bağımlılık grafiği, görsel boyutlandırma, önceden sıkıştırma |
| `smearjs/hmr` | sıcak bileşen değiştirme |
| `smearjs/lwlaf` | LwLaF köprüsü (`invoke`, `command`, `event`) |
| `smearjs/scheduler`, `/worker`, `/network`, `/service-worker`, `/json` | öncelikler ve boşta iş, worker'lar, istek motoru, service worker yardımcıları, JSON araçları |

Tipler, kaynakların yanında `.d.ts` dosyaları olarak gelir.

### Derleyici

`smearjs/compiler` (`compile(code, options)` veya bir Vite/Rollup eklentisi olarak `smear()`), `h("kind", ...)` çağrılarını, öğe fabrikalarını ve JSX çalışma zamanını `elementCompiled(kind, staticProps, dynamicProps, children)` çağrılarına dönüştürür:

- statik özellikler derleme zamanında bir kez normalleştirilir (renkler RGBA'ya, kenarlar dört değere, uzunluklar ve eğriler normalleştirilir) ve dondurulmuş paylaşılan nesnelere yükseltilir; bunlar için çalışma zamanında hiçbir şey ayrıştırılmaz veya doğrulanmaz;
- sabit metin çocukları `content` içinde birleştirilir;
- bilinmeyen özellikler ve hatalı değerler `file:line:col` bilgisiyle derleme zamanı uyarısı olur;
- yerel sabit `src` değerine sahip `image` öğeleri, `width` ve `height` değerlerini dosya başlığından alır;
- `analyze` ve `plan`, modül grafiğini (içe aktarmalar, tembel ve dinamik parçalar, `image` `src` varlıkları, `fetch` uç noktaları) ve öncelikli bir yükleme planını oluşturur.

Derleyici isteğe bağlıdır; çıktı derlenmemiş kaynakla aynı şekilde davranır.

### Kod tabanının kuralları

Yalnızca JavaScript, çalışma zamanı bağımlılığı yok, `eval` veya `new Function` yok, `// shortcut:` notları dışında yorum yok.

### Düz HTML tarzı UI

`h("div", { className, style: { padding: "8px 16px", display: "flex", gap: 8 } }, ...)` ve JSX `<div style={...}>` hiçbir değişiklik gerektirmeden çalışır. HTML etiketleri (`div span p h1-h6 a ul li button input textarea img select ...`) Nrl öğelerine eşlenir; CSS bildirimleri (nesne, kebab veya camel biçiminde ya da bir `style` dizgisi) Nrl özelliklerine eşlenir ve `onClick/onInput/onChange` işleyicileri `{ target: { value, checked }, value }` biçiminde bir olay alır. `className`, `id`, `href` ve benzerleri atılır; Nrl karşılığı olmayan CSS (`position`, `font-family`, ...) geliştirme modunda uyarı verir. `htmlToNrl(tag, props)` ve `cssToNrl(style)` çeviriyi açığa çıkarır. Derleme zamanı derleyicisi HTML etiketlerini yeniden yazmaz (çalışma zamanında çevrilirler); derlenmiş hızlı yol için Nrl türlerini kullanın.

### Mevcut web ön yüzleri (`smearjs/web`)

`runWeb({ html, readFile, execute })`, klasik bir DOM sayfasını (HTML, `<style>`/`<link>` CSS, `<script>`) ağacı Nrl işlem akışına işlenen bir DOM taklidine karşı çalıştırır: `document.createElement`, `querySelector(All)`, `classList`, `style`, `dataset`, `innerHTML`, kabarcıklanmalı `addEventListener`, `localStorage`, `matchMedia` ve gözlemci taslakları. Stil sayfaları ayrıştırılır ve eşleştirilir (etiket/sınıf/id/öznitelik/birleştiriciler, `:hover`/`:active`/`:focus`, `var()`, `@media`), ardından Nrl özelliklerine eşlenir; `:hover` arka planı `hoverBackground` olur. `smearjs/web/node`, `loadFrontend("index.html")` ve bir CLI ekler: `node src/web/node.js frontend/index.html out.json` ilk Nrl ağacını yazar. Döndürülen `host`, yerel taraf için `connectNrl`'e verilir. `position: absolute/fixed`, `linear-gradient`, `calc()`/`min()`/`clamp()` (yüzde ile px karışık değil), `color-mix()`, `::before`/`::after`, yazı tipleri ve metin stilleri, odak/imleç/kaydırma/tekerlek olayları ve yerleşim okumaları (`getBoundingClientRect`, yerel taraftan beslenir) desteklenir; canvas, video, dönüşümler ve animasyonlar desteklenmez. `createBridge` (`smearjs/web/bridge`) ve `node src/web/serve.js <config.mjs>`, bir sayfanın mantığını yerel bir çizici için JSON satırları ana bilgisayarı olarak çalıştırır; protokol ve gereken Nrl API'si: `ports/cascade/NATIVE.md`.

---

## Español

### Smear

Biblioteca de UI reactiva de grano fino. Un cambio de señal parchea exactamente el nodo o la propiedad de Nrl que la lee: sin DOM virtual, sin re-renderizado, sin DOM del navegador, sin HTML ni CSS, sin paso de compilación y sin dependencias de runtime.

Smear renderiza en [Nrl](../Nrl), la biblioteca de renderizado nativa de Cascade. Tu código construye un árbol de elementos (`div`, `row`, `column`, `text`, `input`, `button`, ...), le aplica estilos con las propiedades de constructor de Nrl (`padding`, `gap`, `background`, `hoverBackground`, ...) y maneja los eventos de Nrl. Smear mantiene un árbol retenido y envía parches a nivel de nodo (crear, establecer, insertar, eliminar, escuchar) a un puente.

> Nrl todavía no expone una API a nivel de nodo para JS. Hasta que lo haga, Smear funciona sobre su propio host en memoria (pruebas, instantáneas, sin interfaz) y el contrato del puente.

### Inicio rápido

```js
import { signal, computed, mount, column, row, text, button, input, each, when, bind } from "smearjs";

function Counter() {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const name = signal("");
  return column({ padding: 16, gap: 8, background: "#f6f8fa" },
    text({ size: 20, bold: true }, () => `Count ${count()} (x2 = ${double()})`),
    row({ gap: 8 },
      button({ padding: [6, 12], background: "#2f6feb", hoverBackground: "#1f5fd8", radius: 6, onClick: () => count.set((n) => n + 1) },
        text({ color: "#fff" }, "Add")),
    ),
    input({ "bind:value": name, placeholder: "Your name" }),
    when(() => name() !== "", () => text(() => `Hello ${name()}`)),
  );
}

const app = mount(Counter, { host });
```

`count()` dentro de `text(...)` es lo único que se vuelve a ejecutar cuando cambia `count`: una sola operación `["s", id, "content", "Count 1 ..."]`. No se toca nada más.

### Elementos y propiedades

`div`, `row`, `column`, `stack`, `grid`, `text`, `button`, `input`, `textarea`, `image`, `icon`, `checkbox`, `switch_`, `slider`, `radio`, `select`, `tabs`, `dialog` y `list` corresponden uno a uno con los elementos y widgets de Nrl. Se llaman como `column(props, ...children)` o `column(...children)`, o como `h("column", props, ...children)`; JSX funciona a través de `smearjs/jsx-runtime` (`jsxImportSource: "smearjs"`, los nombres intrínsecos son los nombres de elementos de arriba).

Cada propiedad acepta un valor simple o una función. Una función (una señal, un `computed` o una flecha) hace que la propiedad sea reactiva y solo parchea esa propiedad.

| Grupo | Propiedades |
|---|---|
| Diseño | `direction`, `columns`, `span`, `padding`, `margin`, `gap`, `grow`, `noShrink`, `width`, `height`, `size`, `fill`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `alignItems`, `alignSelf`, `justify`, `absolute`, `fixed` |
| Aspecto | `background`, `hoverBackground`, `pressBackground`, `radius`, `border`, `focusBorder`, `shadow`, `opacity`, `clip`, `scroll`, `pointer`, `layer`, `transition`, `appear` |
| Semántica | `role`, `label`, `tooltip`, `checked`, `selected`, `modal`, `focusable`, `key` |
| Texto | `content`, `size`, `color`, `bold` |
| Widgets | `value`, `placeholder`, `rows`, `look`, `caption`, `title`, `titles`, `options`, `min`, `max`, `rowHeight`, `src`, `path`, `stroke`, `viewbox` |
| Eventos | `onClick`, `onHover`, `onDrag`, `onKey`, `onPinch`, `onValue`, `onChange`, `onSubmit`, `onToggle`, `onSelect`, `onDismiss` |
| Smear | `style` (objeto con las propiedades anteriores), `ref`, `use`, `outro`, `bind:*` |

Valores: los colores son `"#rgb"`, `"#rrggbb"`, `"#rrggbbaa"`, `rgb()`, `rgba()`, `0xRRGGBB` o `[r, g, b, a]`; las longitudes son números en px, `"50%"` o `"auto"`; los bordes son `8`, `[vertical, horizontal]` o `[t, r, b, l]`; `transition` es `{ duration, delay, curve }` con las curvas `linear`, `easeIn`, `easeOut`, `easeInOut`, `back`, `[x1,y1,x2,y2]` o `{ spring }`, ejecutadas por la capa de animación de Nrl.

Las propiedades desconocidas y los valores incorrectos avisan una vez en desarrollo (`setDev(false)` o `NODE_ENV=production` lo silencian; `onWarn(fn)` redirige los avisos). No existen `class`, `id` ni `style` como cadena.

### Reactividad

`signal`, `computed` (señales derivadas), `effect`, `batch`, `untrack`, `selector`, `store` (objeto reactivo profundo), `resource` (asíncrono con estados), `createRoot`, `onCleanup`.

`watch(fn)` es un efecto cuyo valor de retorno es su limpieza. `onMount(fn)` se ejecuta después de construir el árbol, `onDestroy` es `onCleanup`, y `tick()` se resuelve cuando terminan las actualizaciones pendientes.

Contexto: `createContext`, `provide(ctx, value, () => ...)`, `useContext`.

Almacenes con el contrato de Svelte: `writable`, `readable`, `derived`, `get`; `fromStore(store)` devuelve una señal que se desuscribe con su propietario, y `toStore(signal)` hace lo contrario.

### Componentes, propiedades, hijos, slots

Un componente es una función `(props) => child`. Los hijos llegan como `props.children`; los slots con nombre y los snippets son propiedades de función.

```js
const Panel = (props) => column({ gap: 4 }, slot(props.header, "Title"), slot(props.children));
h(Panel, { header: (t) => text({ bold: true }, t) }, text("body"));
```

`slot(value, ...args)` llama a un slot de función o pasa un valor tal cual, y `mergeProps(defaults, props)` y `splitProps(props, keys)` mantienen las propiedades perezosas.

### Enlaces, acciones, referencias

`"bind:value": sig` (o `value: bind(sig)`) enlaza en dos sentidos `input`, `textarea`, `slider` (`value`), `checkbox` (`checked`), `switch_` (`on`), `select`, `tabs` (`selected`) y `radio` (`group` más `value`).

`use: [action, param]` ejecuta `action(node, param)` una vez; si devuelve una función o `{ update, destroy }`, Smear la llama cuando cambian los parámetros (si `param` es una señal) y cuando se destruye el propietario del nodo. `ref: signal` o `ref: fn` recibe el nodo.

### Control de flujo

| | |
|---|---|
| `when(test, then, otherwise)` | se vuelve a renderizar solo cuando cambia la veracidad |
| `match(source, cases, fallback)` | casos como objeto o `[[test, render]]` |
| `each(list, key, (item, index) => ..., fallback)` | con clave; `item` e `index` son señales, las filas se reutilizan, se mueven y se destruyen individualmente |
| `awaitBlock(promise, { pending, then, catch })` | |
| `errorBoundary(render, (error, retry) => ...)` | captura errores de renderizado y errores en efectos posteriores |
| `suspense(render, fallback)` | muestra `fallback` mientras cargan los `resource` internos |
| `portal(render, props)` | pinta en su propia capa por encima de todo, sin recortes |
| `transition(render, spec)` | animación `appear` y `outro` mediante transiciones de Nrl |

### Animación

Propiedades: `transition: { duration, curve }` y `appear` pertenecen a la capa de animación propia de Nrl; la posición, el tamaño, la opacidad y el fondo sólido se suavizan de forma nativa. `outro` mantiene vivo un nodo, lo desvanece y lo elimina después.

Controlada por JS: `tween(source, { duration, curve })` y `spring(source, { stiffness, damping })` devuelven señales animadas; `curves` contiene las funciones de easing; `setClock` / `manualClock` reemplazan la fuente de fotogramas (los ticks de fotograma de Nrl, las pruebas).

### Backends e instantáneas

```js
import { mountNrl, renderSnapshot, renderPixmap, dump } from "smearjs";

mountNrl(App, bridge);                   // bridge: { apply(opsJson), onEvent(fn) }
const snap = renderSnapshot(App);        // { tree, ops, host, dispose }: SSR-equivalent, plain JSON
await renderPixmap(App, { width: 800, height: 600, renderer });  // renderer = Nrl headless pixmap (not exposed yet)
dump(snap.host);                         // text outline of the tree
```

El flujo de operaciones es `["c", id, kind]`, `["s", id, prop, value]`, `["i", parentId, id, beforeId|0]` (también mueve), `["r", id]`, `["l", id, event, 1|0]`. `host.dispatch(id, event, ...args)` es el camino de vuelta.

### Módulos

| Importación | Contenido |
|---|---|
| `smearjs` | todo lo anterior |
| `smearjs/jsx-runtime`, `smearjs/jsx-dev-runtime` | JSX |
| `smearjs/router` | enrutador en memoria: `createRouter(routes, { initial, notFound })`, `navigate`, `back`, `forward`, `view`, `params`, `query`, `isActive`, `link` |
| `smearjs/lazy` | `lazy(() => import(...))`, `idle`, `preloadWhenIdle`, `loadFeature` |
| `smearjs/compiler` | precompilación en tiempo de build para elementos de Nrl, grafo de dependencias, dimensionado de imágenes, precompresión |
| `smearjs/hmr` | reemplazo de componentes en caliente |
| `smearjs/lwlaf` | puente de LwLaF (`invoke`, `command`, `event`) |
| `smearjs/scheduler`, `/worker`, `/network`, `/service-worker`, `/json` | prioridades y trabajo en reposo, workers, motor de peticiones, ayudas para service worker, herramientas JSON |

Los tipos se entregan como `.d.ts` junto a las fuentes.

### Compilador

`smearjs/compiler` (`compile(code, options)` o `smear()` como plugin de Vite/Rollup) reescribe las llamadas a `h("kind", ...)`, las fábricas de elementos y el runtime de JSX en `elementCompiled(kind, staticProps, dynamicProps, children)`:

- las propiedades estáticas se normalizan una vez en tiempo de build (colores a RGBA, bordes a cuatro valores, longitudes, curvas) y se elevan a objetos compartidos congelados, de modo que para ellas no se analiza ni valida nada en tiempo de ejecución;
- los hijos de texto literal se pliegan en `content`;
- las propiedades desconocidas y los valores incorrectos se convierten en avisos de build con `file:line:col`;
- los elementos `image` con un `src` literal local reciben `width` y `height` de la cabecera del archivo;
- `analyze` y `plan` construyen el grafo de módulos (importaciones, fragmentos perezosos y dinámicos, recursos `src` de imagen, endpoints de `fetch`) y un plan de carga priorizado.

El compilador es opcional; la salida se comporta igual que el código fuente sin compilar.

### Reglas de la base de código

Solo JavaScript, sin dependencias de runtime, sin `eval` ni `new Function`, sin comentarios salvo las notas `// shortcut:`.

### UI de estilo HTML plano

`h("div", { className, style: { padding: "8px 16px", display: "flex", gap: 8 } }, ...)` y el JSX `<div style={...}>` funcionan sin cambios. Las etiquetas HTML (`div span p h1-h6 a ul li button input textarea img select ...`) se asignan a elementos de Nrl, las declaraciones CSS (objeto, kebab o camel, o una cadena `style`) se asignan a propiedades de Nrl, y los manejadores `onClick/onInput/onChange` reciben un evento `{ target: { value, checked }, value }`. `className`, `id`, `href` y similares se descartan; el CSS sin equivalente en Nrl (`position`, `font-family`, ...) avisa en desarrollo. `htmlToNrl(tag, props)` y `cssToNrl(style)` exponen la traducción. El compilador en tiempo de build no reescribe las etiquetas HTML (se traducen en tiempo de ejecución); para la ruta rápida compilada, usa los tipos de Nrl.

### Frontends web existentes (`smearjs/web`)

`runWeb({ html, readFile, execute })` ejecuta una página DOM clásica (HTML, CSS en `<style>`/`<link>`, `<script>`) sobre una simulación de DOM cuyo árbol se vuelca al flujo de operaciones de Nrl: `document.createElement`, `querySelector(All)`, `classList`, `style`, `dataset`, `innerHTML`, `addEventListener` con propagación, `localStorage`, `matchMedia` y stubs de observadores. Las hojas de estilo se analizan y se emparejan (etiqueta, clase, id, atributo, combinadores, `:hover`/`:active`/`:focus`, `var()`, `@media`) y luego se asignan a propiedades de Nrl; el fondo de `:hover` se convierte en `hoverBackground`. `smearjs/web/node` añade `loadFrontend("index.html")` y una CLI: `node src/web/node.js frontend/index.html out.json` escribe el árbol inicial de Nrl. El `host` devuelto se pasa a `connectNrl` para el lado nativo. Se admiten `position: absolute/fixed`, `linear-gradient`, `calc()`/`min()`/`clamp()` (sin mezclar porcentajes con px), `color-mix()`, `::before`/`::after`, fuentes y estilos de texto, eventos de foco/puntero/desplazamiento/rueda y lecturas de layout (`getBoundingClientRect`, alimentado por el lado nativo); no se admiten canvas, vídeo, transformaciones ni animaciones. `createBridge` (`smearjs/web/bridge`) y `node src/web/serve.js <config.mjs>` ejecutan la lógica de una página como un host de líneas JSON para un renderizador nativo; protocolo y API de Nrl necesaria: `ports/cascade/NATIVE.md`.
---

## Русский

### Smear

Библиотека тонкогранулярного реактивного UI. Изменение сигнала патчит ровно тот узел или свойство Nrl, которое его читает: без виртуального DOM, без перерисовки, без DOM браузера, без HTML и CSS, без шага сборки и без runtime-зависимостей.

Smear рисует через [Nrl](../Nrl), нативную библиотеку отрисовки Cascade. Ваш код строит дерево элементов (`div`, `row`, `column`, `text`, `input`, `button`, ...), оформляет его свойствами-builder'ами Nrl (`padding`, `gap`, `background`, `hoverBackground`, ...) и обрабатывает события Nrl. Smear хранит сохраняемое дерево и отправляет мосту патчи на уровне узлов (создать, задать, вставить, удалить, подписать).

> Nrl пока не открывает JS API на уровне узлов. До тех пор Smear работает со своим хостом в памяти (тесты, снимки, без головы) и контрактом моста.

### Быстрый старт

```js
import { signal, computed, mount, column, row, text, button, input, each, when, bind } from "smearjs";

function Counter() {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const name = signal("");
  return column({ padding: 16, gap: 8, background: "#f6f8fa" },
    text({ size: 20, bold: true }, () => `Count ${count()} (x2 = ${double()})`),
    row({ gap: 8 },
      button({ padding: [6, 12], background: "#2f6feb", hoverBackground: "#1f5fd8", radius: 6, onClick: () => count.set((n) => n + 1) },
        text({ color: "#fff" }, "Add")),
    ),
    input({ "bind:value": name, placeholder: "Your name" }),
    when(() => name() !== "", () => text(() => `Hello ${name()}`)),
  );
}

const app = mount(Counter, { host });
```

`count()` внутри `text(...)` — единственное, что перезапускается при изменении `count`: одна операция `["s", id, "content", "Count 1 ..."]`. Ничего другого не затрагивается.

### Элементы и свойства

`div`, `row`, `column`, `stack`, `grid`, `text`, `button`, `input`, `textarea`, `image`, `icon`, `checkbox`, `switch_`, `slider`, `radio`, `select`, `tabs`, `dialog`, `list` соответствуют элементам и виджетам Nrl один к одному. Их вызывают как `column(props, ...children)` или `column(...children)`, либо как `h("column", props, ...children)`; JSX работает через `smearjs/jsx-runtime` (`jsxImportSource: "smearjs"`, встроенные имена — имена элементов выше).

Каждое свойство принимает обычное значение или функцию. Функция (сигнал, `computed` или стрелочная функция) делает свойство реактивным и патчит только его.

| Группа | Свойства |
|---|---|
| Раскладка | `direction`, `columns`, `span`, `padding`, `margin`, `gap`, `grow`, `noShrink`, `width`, `height`, `size`, `fill`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`, `alignItems`, `alignSelf`, `justify`, `absolute`, `fixed` |
| Внешний вид | `background`, `hoverBackground`, `pressBackground`, `radius`, `border`, `focusBorder`, `shadow`, `opacity`, `clip`, `scroll`, `pointer`, `layer`, `transition`, `appear` |
| Семантика | `role`, `label`, `tooltip`, `checked`, `selected`, `modal`, `focusable`, `key` |
| Текст | `content`, `size`, `color`, `bold` |
| Виджеты | `value`, `placeholder`, `rows`, `look`, `caption`, `title`, `titles`, `options`, `min`, `max`, `rowHeight`, `src`, `path`, `stroke`, `viewbox` |
| События | `onClick`, `onHover`, `onDrag`, `onKey`, `onPinch`, `onValue`, `onChange`, `onSubmit`, `onToggle`, `onSelect`, `onDismiss` |
| Smear | `style` (объект с перечисленными выше свойствами), `ref`, `use`, `outro`, `bind:*` |

Значения: цвета — `"#rgb"`, `"#rrggbb"`, `"#rrggbbaa"`, `rgb()`, `rgba()`, `0xRRGGBB` или `[r, g, b, a]`; длины — числа в px, `"50%"` или `"auto"`; отступы — `8`, `[vertical, horizontal]` или `[t, r, b, l]`; `transition` — `{ duration, delay, curve }` с кривыми `linear`, `easeIn`, `easeOut`, `easeInOut`, `back`, `[x1,y1,x2,y2]` или `{ spring }`, которые выполняет слой анимации Nrl.

Неизвестные свойства и неверные значения в режиме разработки выдают предупреждение один раз (`setDev(false)` или `NODE_ENV=production` их отключают; `onWarn(fn)` перенаправляет их). Строк `class`, `id` или `style` нет.

### Реактивность

`signal`, `computed` (производные сигналы), `effect`, `batch`, `untrack`, `selector`, `store` (глубокий реактивный объект), `resource` (асинхронный, с состояниями), `createRoot`, `onCleanup`.

`watch(fn)` — эффект, возвращаемое значение которого является его очисткой. `onMount(fn)` выполняется после построения дерева, `onDestroy` — это `onCleanup`, `tick()` завершается после отложенных обновлений.

Контекст: `createContext`, `provide(ctx, value, () => ...)`, `useContext`.

Хранилища по контракту Svelte: `writable`, `readable`, `derived`, `get`; `fromStore(store)` даёт сигнал, который отписывается вместе со своим владельцем, `toStore(signal)` — наоборот.

### Компоненты, свойства, дочерние элементы, слоты

Компонент — это функция `(props) => child`. Дочерние элементы приходят как `props.children`; именованные слоты и сниппеты — это функциональные свойства.

```js
const Panel = (props) => column({ gap: 4 }, slot(props.header, "Title"), slot(props.children));
h(Panel, { header: (t) => text({ bold: true }, t) }, text("body"));
```

`slot(value, ...args)` вызывает функциональный слот или передаёт значение как есть; `mergeProps(defaults, props)` и `splitProps(props, keys)` сохраняют свойства ленивыми.

### Связывания, действия, ссылки

`"bind:value": sig` (или `value: bind(sig)`) связывает в обоих направлениях `input`, `textarea`, `slider` (`value`), `checkbox` (`checked`), `switch_` (`on`), `select`, `tabs` (`selected`) и `radio` (`group` плюс `value`).

`use: [action, param]` выполняет `action(node, param)` один раз; если она возвращает функцию или `{ update, destroy }`, Smear вызывает её при изменении параметров (когда `param` — сигнал) и при уничтожении владельца узла. `ref: signal` или `ref: fn` получает узел.

### Управление потоком

| | |
|---|---|
| `when(test, then, otherwise)` | перерисовывает только при изменении истинности |
| `match(source, cases, fallback)` | случаи как объект или `[[test, render]]` |
| `each(list, key, (item, index) => ..., fallback)` | с ключом; `item` и `index` — сигналы, строки переиспользуются, перемещаются и уничтожаются поштучно |
| `awaitBlock(promise, { pending, then, catch })` | |
| `errorBoundary(render, (error, retry) => ...)` | перехватывает ошибки рендеринга и ошибки в последующих эффектах |
| `suspense(render, fallback)` | показывает `fallback`, пока загружаются внутренние `resource` |
| `portal(render, props)` | рисует на собственном слое поверх всего, без обрезки |
| `transition(render, spec)` | анимация `appear` и `outro` через переходы Nrl |

### Анимация

Свойства: `transition: { duration, curve }` и `appear` относятся к собственному слою анимации Nrl; позиция, размер, прозрачность и сплошной фон изменяются нативно. `outro` оставляет узел живым, плавно скрывает его и затем удаляет.

Управляемые из JS: `tween(source, { duration, curve })` и `spring(source, { stiffness, damping })` возвращают анимированные сигналы; `curves` содержит функции плавности; `setClock` / `manualClock` заменяют источник кадров (такты кадров Nrl, тесты).

### Бэкенды и снимки

```js
import { mountNrl, renderSnapshot, renderPixmap, dump } from "smearjs";

mountNrl(App, bridge);                   // bridge: { apply(opsJson), onEvent(fn) }
const snap = renderSnapshot(App);        // { tree, ops, host, dispose }: SSR-equivalent, plain JSON
await renderPixmap(App, { width: 800, height: 600, renderer });  // renderer = Nrl headless pixmap (not exposed yet)
dump(snap.host);                         // text outline of the tree
```

Поток операций: `["c", id, kind]`, `["s", id, prop, value]`, `["i", parentId, id, beforeId|0]` (также перемещает), `["r", id]`, `["l", id, event, 1|0]`. Обратный путь — `host.dispatch(id, event, ...args)`.

### Модули

| Импорт | Содержимое |
|---|---|
| `smearjs` | всё перечисленное выше |
| `smearjs/jsx-runtime`, `smearjs/jsx-dev-runtime` | JSX |
| `smearjs/router` | маршрутизатор в памяти: `createRouter(routes, { initial, notFound })`, `navigate`, `back`, `forward`, `view`, `params`, `query`, `isActive`, `link` |
| `smearjs/lazy` | `lazy(() => import(...))`, `idle`, `preloadWhenIdle`, `loadFeature` |
| `smearjs/compiler` | предкомпиляция на этапе сборки для элементов Nrl, граф зависимостей, размеры изображений, предварительное сжатие |
| `smearjs/hmr` | горячая замена компонентов |
| `smearjs/lwlaf` | мост LwLaF (`invoke`, `command`, `event`) |
| `smearjs/scheduler`, `/worker`, `/network`, `/service-worker`, `/json` | приоритеты и работа в простое, воркеры, движок запросов, помощники service worker, инструменты JSON |

Типы поставляются как `.d.ts` рядом с исходниками.

### Компилятор

`smearjs/compiler` (`compile(code, options)` или `smear()` как плагин Vite/Rollup) переписывает вызовы `h("kind", ...)`, фабрики элементов и JSX-рантайм в `elementCompiled(kind, staticProps, dynamicProps, children)`:

- статические свойства нормализуются один раз на этапе сборки (цвета в RGBA, отступы в четыре значения, длины, кривые) и выносятся в замороженные общие объекты, поэтому для них ничего не разбирается и не проверяется во время выполнения;
- литеральный текст в дочерних элементах сворачивается в `content`;
- неизвестные свойства и неверные значения становятся предупреждениями сборки с `file:line:col`;
- элементы `image` с локальным литеральным `src` получают `width` и `height` из заголовка файла;
- `analyze` и `plan` строят граф модулей (импорты, ленивые и динамические чанки, ресурсы `src` изображений, эндпоинты `fetch`) и приоритизированный план загрузки.

Компилятор необязателен; результат работает так же, как несобранный исходник.

### Правила кодовой базы

Только JavaScript, без runtime-зависимостей, без `eval` и `new Function`, без комментариев, кроме заметок `// shortcut:`.

### Обычный UI в стиле HTML

`h("div", { className, style: { padding: "8px 16px", display: "flex", gap: 8 } }, ...)` и JSX `<div style={...}>` работают без изменений. HTML-теги (`div span p h1-h6 a ul li button input textarea img select ...`) соответствуют элементам Nrl, CSS-объявления (объект, kebab или camel, либо строка `style`) — свойствам Nrl, а обработчики `onClick/onInput/onChange` получают событие `{ target: { value, checked }, value }`. `className`, `id`, `href` и подобные атрибуты отбрасываются; CSS без аналога в Nrl (`position`, `font-family`, ...) выдаёт предупреждение в режиме разработки. `htmlToNrl(tag, props)` и `cssToNrl(style)` открывают перевод. Компилятор на этапе сборки не переписывает HTML-теги (они переводятся во время выполнения); для быстрого скомпилированного пути используйте виды Nrl.

### Существующие веб-фронтенды (`smearjs/web`)

`runWeb({ html, readFile, execute })` запускает классическую DOM-страницу (HTML, CSS из `<style>`/`<link>`, `<script>`) против DOM-заглушки, дерево которой передаётся в поток операций Nrl: `document.createElement`, `querySelector(All)`, `classList`, `style`, `dataset`, `innerHTML`, `addEventListener` с всплытием, `localStorage`, `matchMedia` и заглушки наблюдателей. Таблицы стилей разбираются и сопоставляются (тег/класс/id/атрибут/комбинаторы, `:hover`/`:active`/`:focus`, `var()`, `@media`), затем отображаются в свойства Nrl; фон `:hover` становится `hoverBackground`. `smearjs/web/node` добавляет `loadFrontend("index.html")` и CLI: `node src/web/node.js frontend/index.html out.json` записывает начальное дерево Nrl. Возвращённый `host` передаётся в `connectNrl` для нативной стороны. Поддерживаются `position: absolute/fixed`, `linear-gradient`, `calc()`/`min()`/`clamp()` (без смешивания процентов и px), `color-mix()`, `::before`/`::after`, шрифты и стили текста, события фокуса, указателя, прокрутки и колеса, а также чтение раскладки (`getBoundingClientRect`, которое заполняет нативная сторона); canvas, video, трансформации и анимации не поддерживаются. `createBridge` (`smearjs/web/bridge`) и `node src/web/serve.js <config.mjs>` запускают логику страницы как хост JSON-строк для нативного рендерера; протокол и нужный API Nrl описаны в `ports/cascade/NATIVE.md`.

---

## 中文

### Smear

细粒度响应式 UI 库。信号变化时，只会修补读取该信号的 Nrl 节点或属性：没有虚拟 DOM，没有重新渲染，没有浏览器 DOM，没有 HTML 或 CSS，没有构建步骤，也没有运行时依赖。

Smear 渲染到 [Nrl](../Nrl)，即 Cascade 的原生渲染库。你的代码构建元素树（`div`、`row`、`column`、`text`、`input`、`button` 等），用 Nrl 的构建器属性为其设置样式（`padding`、`gap`、`background`、`hoverBackground` 等），并处理 Nrl 的事件。Smear 维护一棵保留式树，并向桥接层发送节点级补丁（创建、设置、插入、移除、监听）。

> Nrl 尚未向 JS 暴露节点级 API。在此之前，Smear 运行在其自带的内存宿主（用于测试、快照和无界面环境）以及桥接协议上。

### 快速开始

```js
import { signal, computed, mount, column, row, text, button, input, each, when, bind } from "smearjs";

function Counter() {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const name = signal("");
  return column({ padding: 16, gap: 8, background: "#f6f8fa" },
    text({ size: 20, bold: true }, () => `Count ${count()} (x2 = ${double()})`),
    row({ gap: 8 },
      button({ padding: [6, 12], background: "#2f6feb", hoverBackground: "#1f5fd8", radius: 6, onClick: () => count.set((n) => n + 1) },
        text({ color: "#fff" }, "Add")),
    ),
    input({ "bind:value": name, placeholder: "Your name" }),
    when(() => name() !== "", () => text(() => `Hello ${name()}`)),
  );
}

const app = mount(Counter, { host });
```

`text(...)` 中的 `count()` 是唯一会在 `count` 变化时重新运行的部分：只产生一个 `["s", id, "content", "Count 1 ..."]` 操作，其他内容都不会被触及。

### 元素与属性

`div`、`row`、`column`、`stack`、`grid`、`text`、`button`、`input`、`textarea`、`image`、`icon`、`checkbox`、`switch_`、`slider`、`radio`、`select`、`tabs`、`dialog`、`list` 与 Nrl 的元素和组件一一对应。可以用 `column(props, ...children)` 或 `column(...children)` 调用，也可以使用 `h("column", props, ...children)`；JSX 通过 `smearjs/jsx-runtime` 工作（`jsxImportSource: "smearjs"`，内置名称即上述元素名）。

每个属性既可以接受普通值，也可以接受函数。函数（信号、`computed` 或箭头函数）会使该属性具有响应性，并且只修补该属性。

| 分组 | 属性 |
|---|---|
| 布局 | `direction`、`columns`、`span`、`padding`、`margin`、`gap`、`grow`、`noShrink`、`width`、`height`、`size`、`fill`、`minWidth`、`minHeight`、`maxWidth`、`maxHeight`、`alignItems`、`alignSelf`、`justify`、`absolute`、`fixed` |
| 外观 | `background`、`hoverBackground`、`pressBackground`、`radius`、`border`、`focusBorder`、`shadow`、`opacity`、`clip`、`scroll`、`pointer`、`layer`、`transition`、`appear` |
| 语义 | `role`、`label`、`tooltip`、`checked`、`selected`、`modal`、`focusable`、`key` |
| 文本 | `content`、`size`、`color`、`bold` |
| 组件 | `value`、`placeholder`、`rows`、`look`、`caption`、`title`、`titles`、`options`、`min`、`max`、`rowHeight`、`src`、`path`、`stroke`、`viewbox` |
| 事件 | `onClick`、`onHover`、`onDrag`、`onKey`、`onPinch`、`onValue`、`onChange`、`onSubmit`、`onToggle`、`onSelect`、`onDismiss` |
| Smear | `style`（上述属性组成的对象）、`ref`、`use`、`outro`、`bind:*` |

取值方面：颜色可以是 `"#rgb"`、`"#rrggbb"`、`"#rrggbbaa"`、`rgb()`、`rgba()`、`0xRRGGBB` 或 `[r, g, b, a]`；长度可以是 px 数值、`"50%"` 或 `"auto"`；边距可以是 `8`、`[vertical, horizontal]` 或 `[t, r, b, l]`；`transition` 为 `{ duration, delay, curve }`，曲线可以是 `linear`、`easeIn`、`easeOut`、`easeInOut`、`back`、`[x1,y1,x2,y2]` 或 `{ spring }`，由 Nrl 的动画层执行。

未知属性和错误取值在开发模式下会警告一次（`setDev(false)` 或 `NODE_ENV=production` 可以关闭警告；`onWarn(fn)` 可以重定向警告）。不存在 `class`、`id` 或字符串形式的 `style`。

### 响应式

`signal`、`computed`（派生信号）、`effect`、`batch`、`untrack`、`selector`、`store`（深度响应式对象）、`resource`（带状态的异步）、`createRoot`、`onCleanup`。

`watch(fn)` 是一个副作用，其返回值就是清理函数。`onMount(fn)` 会在树构建完成后运行，`onDestroy` 即 `onCleanup`，`tick()` 会在待处理的更新完成后解析。

上下文：`createContext`、`provide(ctx, value, () => ...)`、`useContext`。

符合 Svelte 约定的 store：`writable`、`readable`、`derived`、`get`；`fromStore(store)` 返回一个随其所有者取消订阅的信号，`toStore(signal)` 则是反向操作。

### 组件、属性、子元素、插槽

组件就是一个函数 `(props) => child`。子元素通过 `props.children` 传入；具名插槽和片段是函数类型的属性。

```js
const Panel = (props) => column({ gap: 4 }, slot(props.header, "Title"), slot(props.children));
h(Panel, { header: (t) => text({ bold: true }, t) }, text("body"));
```

`slot(value, ...args)` 会调用函数插槽，或原样传递值；`mergeProps(defaults, props)` 和 `splitProps(props, keys)` 用于保持属性的惰性。

### 绑定、动作、引用

`"bind:value": sig`（或 `value: bind(sig)`）可对 `input`、`textarea`、`slider`（`value`）、`checkbox`（`checked`）、`switch_`（`on`）、`select`、`tabs`（`selected`）和 `radio`（`group` 加 `value`）进行双向绑定。

`use: [action, param]` 只运行一次 `action(node, param)`；如果它返回函数或 `{ update, destroy }`，Smear 会在参数变化时（当 `param` 是信号时）以及节点所有者被销毁时调用它。`ref: signal` 或 `ref: fn` 会接收该节点。

### 控制流

| | |
|---|---|
| `when(test, then, otherwise)` | 仅在真假值变化时重新渲染 |
| `match(source, cases, fallback)` | 分支可以是对象或 `[[test, render]]` |
| `each(list, key, (item, index) => ..., fallback)` | 按键；`item` 和 `index` 是信号，行会被复用、移动并单独销毁 |
| `awaitBlock(promise, { pending, then, catch })` | |
| `errorBoundary(render, (error, retry) => ...)` | 捕获渲染错误以及之后副作用中的错误 |
| `suspense(render, fallback)` | 在内部 `resource` 加载期间显示 `fallback` |
| `portal(render, props)` | 在自己的图层上绘制，位于所有内容之上，且不被裁剪 |
| `transition(render, spec)` | 通过 Nrl 过渡实现 `appear` 和 `outro` 动画 |

### 动画

属性：`transition: { duration, curve }` 和 `appear` 由 Nrl 自己的动画层处理；位置、尺寸、不透明度和纯色背景会以原生方式缓动。`outro` 会让节点保持存活、淡出，之后再将其移除。

由 JS 驱动：`tween(source, { duration, curve })` 和 `spring(source, { stiffness, damping })` 返回动画信号；`curves` 包含缓动函数；`setClock` / `manualClock` 可替换帧来源（Nrl 的帧节拍，用于测试）。

### 后端与快照

```js
import { mountNrl, renderSnapshot, renderPixmap, dump } from "smearjs";

mountNrl(App, bridge);                   // bridge: { apply(opsJson), onEvent(fn) }
const snap = renderSnapshot(App);        // { tree, ops, host, dispose }: SSR-equivalent, plain JSON
await renderPixmap(App, { width: 800, height: 600, renderer });  // renderer = Nrl headless pixmap (not exposed yet)
dump(snap.host);                         // text outline of the tree
```

操作流为 `["c", id, kind]`、`["s", id, prop, value]`、`["i", parentId, id, beforeId|0]`（也用于移动）、`["r", id]`、`["l", id, event, 1|0]`。`host.dispatch(id, event, ...args)` 是回传的途径。

### 模块

| 导入 | 内容 |
|---|---|
| `smearjs` | 以上全部内容 |
| `smearjs/jsx-runtime`、`smearjs/jsx-dev-runtime` | JSX |
| `smearjs/router` | 内存路由器：`createRouter(routes, { initial, notFound })`、`navigate`、`back`、`forward`、`view`、`params`、`query`、`isActive`、`link` |
| `smearjs/lazy` | `lazy(() => import(...))`、`idle`、`preloadWhenIdle`、`loadFeature` |
| `smearjs/compiler` | 针对 Nrl 元素的构建时预编译、依赖图、图片尺寸计算、预压缩 |
| `smearjs/hmr` | 热组件替换 |
| `smearjs/lwlaf` | LwLaF 桥接（`invoke`、`command`、`event`） |
| `smearjs/scheduler`、`/worker`、`/network`、`/service-worker`、`/json` | 优先级与空闲任务、worker、请求引擎、service worker 辅助工具、JSON 工具 |

类型定义以 `.d.ts` 文件的形式与源码放在一起发布。

### 编译器

`smearjs/compiler`（`compile(code, options)`，或作为 Vite/Rollup 插件使用的 `smear()`）会将 `h("kind", ...)` 调用、元素工厂和 JSX 运行时改写为 `elementCompiled(kind, staticProps, dynamicProps, children)`：

- 静态属性在构建时规范化一次（颜色转为 RGBA，边距转为四个值，长度和曲线同样处理），并被提升为冻结的共享对象，因此这些属性在运行时无需解析或校验；
- 字面文本子节点会被合并进 `content`；
- 未知属性和错误取值会变成带有 `file:line:col` 的构建警告；
- 使用本地字面量 `src` 的 `image` 元素，其 `width` 和 `height` 会从文件头中获取；
- `analyze` 和 `plan` 会构建模块图（导入、惰性与动态分块、图片 `src` 资源、`fetch` 端点）以及有优先级的加载计划。

编译器是可选的；输出行为与未编译的源码相同。

### 代码库规则

仅使用 JavaScript，没有运行时依赖，不使用 `eval` 或 `new Function`，除 `// shortcut:` 注释外不写注释。

### 普通的 HTML 风格 UI

`h("div", { className, style: { padding: "8px 16px", display: "flex", gap: 8 } }, ...)` 和 JSX 的 `<div style={...}>` 无需修改即可使用。HTML 标签（`div span p h1-h6 a ul li button input textarea img select ...`）会映射为 Nrl 元素，CSS 声明（对象、kebab 或 camel 形式，或 `style` 字符串）会映射为 Nrl 属性，`onClick/onInput/onChange` 处理器会收到 `{ target: { value, checked }, value }` 形式的事件。`className`、`id`、`href` 等会被丢弃；Nrl 中没有对应项的 CSS（`position`、`font-family` 等）会在开发模式下发出警告。`htmlToNrl(tag, props)` 和 `cssToNrl(style)` 暴露了转换功能。构建时编译器不会改写 HTML 标签（它们在运行时转换）；若要使用编译后的快速路径，请使用 Nrl 的元素类型。

### 现有的 Web 前端（`smearjs/web`）

`runWeb({ html, readFile, execute })` 会在一个 DOM 模拟层上运行经典的 DOM 页面（HTML、`<style>`/`<link>` 中的 CSS、`<script>`），其树会被提交到 Nrl 操作流中：`document.createElement`、`querySelector(All)`、`classList`、`style`、`dataset`、`innerHTML`、带冒泡的 `addEventListener`、`localStorage`、`matchMedia` 以及观察者桩。样式表会被解析并匹配（标签、类、id、属性、组合器、`:hover`/`:active`/`:focus`、`var()`、`@media`），然后映射为 Nrl 属性；`:hover` 背景会变为 `hoverBackground`。`smearjs/web/node` 添加了 `loadFrontend("index.html")` 和命令行工具：`node src/web/node.js frontend/index.html out.json` 会写出初始 Nrl 树。返回的 `host` 可以交给 `connectNrl` 以用于原生端。支持 `position: absolute/fixed`、`linear-gradient`、`calc()`/`min()`/`clamp()`（不混用百分比与 px）、`color-mix()`、`::before`/`::after`、字体和文本样式、焦点/指针/滚动/滚轮事件，以及布局读取（`getBoundingClientRect`，由原生端提供数据）；不支持 canvas、video、变换和动画。`createBridge`（`smearjs/web/bridge`）以及 `node src/web/serve.js <config.mjs>` 可将页面逻辑作为 JSON 行宿主运行，供原生渲染器使用；协议以及所需的 Nrl API 见 `ports/cascade/NATIVE.md`。

---

## 日本語

### Smear

きめ細かなリアクティブ UI ライブラリです。シグナルが変化すると、それを読んでいる Nrl のノードまたはプロパティだけがパッチされます。仮想 DOM も、再レンダリングも、ブラウザーの DOM も、HTML や CSS も、ビルドステップも、ランタイム依存もありません。

Smear は、Cascade のネイティブ描画ライブラリである [Nrl](../Nrl) に描画します。コードは要素ツリー（`div`、`row`、`column`、`text`、`input`、`button` など）を組み立て、Nrl のビルダープロパティ（`padding`、`gap`、`background`、`hoverBackground` など）でスタイルを設定し、Nrl のイベントを処理します。Smear は保持型のツリーを管理し、ノード単位のパッチ（作成、設定、挿入、削除、リッスン）をブリッジに送ります。

> Nrl はまだ JS にノード単位の API を公開していません。それまでの間、Smear は独自のメモリ内ホスト（テスト、スナップショット、ヘッドレス実行）とブリッジの仕様の上で動作します。

### クイックスタート

```js
import { signal, computed, mount, column, row, text, button, input, each, when, bind } from "smearjs";

function Counter() {
  const count = signal(0);
  const double = computed(() => count() * 2);
  const name = signal("");
  return column({ padding: 16, gap: 8, background: "#f6f8fa" },
    text({ size: 20, bold: true }, () => `Count ${count()} (x2 = ${double()})`),
    row({ gap: 8 },
      button({ padding: [6, 12], background: "#2f6feb", hoverBackground: "#1f5fd8", radius: 6, onClick: () => count.set((n) => n + 1) },
        text({ color: "#fff" }, "Add")),
    ),
    input({ "bind:value": name, placeholder: "Your name" }),
    when(() => name() !== "", () => text(() => `Hello ${name()}`)),
  );
}

const app = mount(Counter, { host });
```

`text(...)` の中の `count()` は、`count` が変化したときに再実行される唯一の部分です。生成されるのは `["s", id, "content", "Count 1 ..."]` という 1 つの操作だけで、他には何も触れません。

### 要素とプロパティ

`div`、`row`、`column`、`stack`、`grid`、`text`、`button`、`input`、`textarea`、`image`、`icon`、`checkbox`、`switch_`、`slider`、`radio`、`select`、`tabs`、`dialog`、`list` は、Nrl の要素とウィジェットに 1 対 1 で対応します。`column(props, ...children)` または `column(...children)`、あるいは `h("column", props, ...children)` の形で呼び出します。JSX は `smearjs/jsx-runtime` を通じて使えます（`jsxImportSource: "smearjs"`。組み込みの名前は上記の要素名です）。

どのプロパティも、単純な値または関数を受け付けます。関数（シグナル、`computed`、アロー関数）を渡すと、そのプロパティはリアクティブになり、そのプロパティだけがパッチされます。

| グループ | プロパティ |
|---|---|
| レイアウト | `direction`、`columns`、`span`、`padding`、`margin`、`gap`、`grow`、`noShrink`、`width`、`height`、`size`、`fill`、`minWidth`、`minHeight`、`maxWidth`、`maxHeight`、`alignItems`、`alignSelf`、`justify`、`absolute`、`fixed` |
| 見た目 | `background`、`hoverBackground`、`pressBackground`、`radius`、`border`、`focusBorder`、`shadow`、`opacity`、`clip`、`scroll`、`pointer`、`layer`、`transition`、`appear` |
| セマンティクス | `role`、`label`、`tooltip`、`checked`、`selected`、`modal`、`focusable`、`key` |
| テキスト | `content`、`size`、`color`、`bold` |
| ウィジェット | `value`、`placeholder`、`rows`、`look`、`caption`、`title`、`titles`、`options`、`min`、`max`、`rowHeight`、`src`、`path`、`stroke`、`viewbox` |
| イベント | `onClick`、`onHover`、`onDrag`、`onKey`、`onPinch`、`onValue`、`onChange`、`onSubmit`、`onToggle`、`onSelect`、`onDismiss` |
| Smear | `style`（上記プロパティを持つオブジェクト）、`ref`、`use`、`outro`、`bind:*` |

値の形式：色は `"#rgb"`、`"#rrggbb"`、`"#rrggbbaa"`、`rgb()`、`rgba()`、`0xRRGGBB`、`[r, g, b, a]` のいずれか。長さは px の数値、`"50%"`、`"auto"`。辺の余白は `8`、`[vertical, horizontal]`、`[t, r, b, l]` のいずれか。`transition` は `{ duration, delay, curve }` の形で、カーブは `linear`、`easeIn`、`easeOut`、`easeInOut`、`back`、`[x1,y1,x2,y2]`、`{ spring }` のいずれかです。Nrl のアニメーション層が実行します。

未知のプロパティや不正な値は、開発時に 1 回だけ警告されます（`setDev(false)` または `NODE_ENV=production` で警告を止められます。`onWarn(fn)` で警告の送り先を変えられます）。`class`、`id`、文字列の `style` はありません。

### リアクティビティ

`signal`、`computed`（派生シグナル）、`effect`、`batch`、`untrack`、`selector`、`store`（深いリアクティブオブジェクト）、`resource`（状態を持つ非同期処理）、`createRoot`、`onCleanup`。

`watch(fn)` は、戻り値がクリーンアップ関数になるエフェクトです。`onMount(fn)` はツリーの構築後に実行され、`onDestroy` は `onCleanup` と同じです。`tick()` は保留中の更新が終わると解決します。

コンテキスト：`createContext`、`provide(ctx, value, () => ...)`、`useContext`。

Svelte の規約に従うストア：`writable`、`readable`、`derived`、`get`。`fromStore(store)` は所有者と一緒に購読を解除するシグナルを返し、`toStore(signal)` はその逆を行います。

### コンポーネント、プロパティ、子要素、スロット

コンポーネントは `(props) => child` という関数です。子要素は `props.children` として渡されます。名前付きスロットとスニペットは関数型のプロパティです。

```js
const Panel = (props) => column({ gap: 4 }, slot(props.header, "Title"), slot(props.children));
h(Panel, { header: (t) => text({ bold: true }, t) }, text("body"));
```

`slot(value, ...args)` は関数スロットを呼び出すか、値をそのまま通します。`mergeProps(defaults, props)` と `splitProps(props, keys)` は、プロパティを遅延評価のまま保ちます。

### バインディング、アクション、参照

`"bind:value": sig`（または `value: bind(sig)`）は、`input`、`textarea`、`slider`（`value`）、`checkbox`（`checked`）、`switch_`（`on`）、`select`、`tabs`（`selected`）、`radio`（`group` と `value`）で双方向のバインディングを行います。

`use: [action, param]` は `action(node, param)` を 1 回実行します。戻り値が関数または `{ update, destroy }` の場合、Smear は `param` が変化したとき（`param` がシグナルのとき）と、ノードの所有者が破棄されたときにそれを呼び出します。`ref: signal` または `ref: fn` はノードを受け取ります。

### 制御フロー

| | |
|---|---|
| `when(test, then, otherwise)` | 真偽値が変わったときだけ再レンダリングします |
| `match(source, cases, fallback)` | ケースはオブジェクトまたは `[[test, render]]` で指定します |
| `each(list, key, (item, index) => ..., fallback)` | キー付き。`item` と `index` はシグナルで、行は再利用・移動され、個別に破棄されます |
| `awaitBlock(promise, { pending, then, catch })` | |
| `errorBoundary(render, (error, retry) => ...)` | レンダリング中のエラーと、後続のエフェクトのエラーを捕捉します |
| `suspense(render, fallback)` | 内部の `resource` が読み込み中は `fallback` を表示します |
| `portal(render, props)` | 独自のレイヤーに、すべてより前面で、クリッピングなしに描画します |
| `transition(render, spec)` | Nrl のトランジションによる `appear` と `outro` のアニメーション |

### アニメーション

プロパティ：`transition: { duration, curve }` と `appear` は Nrl 独自のアニメーション層によって処理されます。位置、サイズ、不透明度、単色の背景はネイティブにイーズされます。`outro` はノードを残したままフェードアウトさせ、その後で削除します。

JS で駆動するもの：`tween(source, { duration, curve })` と `spring(source, { stiffness, damping })` はアニメーションするシグナルを返します。`curves` にはイージング関数が含まれます。`setClock` と `manualClock` はフレームのソース（Nrl のフレームティック、テスト用）を置き換えます。

### バックエンドとスナップショット

```js
import { mountNrl, renderSnapshot, renderPixmap, dump } from "smearjs";

mountNrl(App, bridge);                   // bridge: { apply(opsJson), onEvent(fn) }
const snap = renderSnapshot(App);        // { tree, ops, host, dispose }: SSR-equivalent, plain JSON
await renderPixmap(App, { width: 800, height: 600, renderer });  // renderer = Nrl headless pixmap (not exposed yet)
dump(snap.host);                         // text outline of the tree
```

操作ストリームは `["c", id, kind]`、`["s", id, prop, value]`、`["i", parentId, id, beforeId|0]`（移動にも使用）、`["r", id]`、`["l", id, event, 1|0]` です。逆方向は `host.dispatch(id, event, ...args)` で行います。

### モジュール

| インポート | 内容 |
|---|---|
| `smearjs` | 上記のすべて |
| `smearjs/jsx-runtime`、`smearjs/jsx-dev-runtime` | JSX |
| `smearjs/router` | メモリ内ルーター：`createRouter(routes, { initial, notFound })`、`navigate`、`back`、`forward`、`view`、`params`、`query`、`isActive`、`link` |
| `smearjs/lazy` | `lazy(() => import(...))`、`idle`、`preloadWhenIdle`、`loadFeature` |
| `smearjs/compiler` | Nrl 要素のビルド時プリコンパイル、依存グラフ、画像サイズの決定、事前圧縮 |
| `smearjs/hmr` | ホットなコンポーネント置換 |
| `smearjs/lwlaf` | LwLaF ブリッジ（`invoke`、`command`、`event`） |
| `smearjs/scheduler`、`/worker`、`/network`、`/service-worker`、`/json` | 優先度とアイドル時の処理、ワーカー、リクエストエンジン、service worker のヘルパー、JSON ツール |

型定義は、ソースと並べて `.d.ts` として提供されます。

### コンパイラー

`smearjs/compiler`（`compile(code, options)`、または Vite/Rollup プラグインとしての `smear()`）は、`h("kind", ...)` の呼び出し、要素ファクトリー、JSX ランタイムを `elementCompiled(kind, staticProps, dynamicProps, children)` の呼び出しに書き換えます。

- 静的プロパティはビルド時に一度だけ正規化されます（色は RGBA、辺は 4 つの値、長さとカーブも同様）。そして凍結された共有オブジェクトに持ち上げられるため、実行時には解析も検証も行われません。
- リテラルのテキスト子要素は `content` にまとめられます。
- 未知のプロパティや不正な値は、`file:line:col` 付きのビルド時警告になります。
- ローカルのリテラル `src` を持つ `image` 要素は、ファイルヘッダーから `width` と `height` を取得します。
- `analyze` と `plan` は、モジュールグラフ（インポート、遅延チャンクと動的チャンク、画像の `src` アセット、`fetch` のエンドポイント）と、優先度付きの読み込み計画を構築します。

コンパイラーは任意です。出力はコンパイルしていないソースと同じように動作します。

### コードベースのルール

JavaScript のみ。ランタイム依存はなし。`eval` と `new Function` は使わず、コメントは `// shortcut:` の注記を除いて書きません。

### プレーンな HTML スタイルの UI

`h("div", { className, style: { padding: "8px 16px", display: "flex", gap: 8 } }, ...)` と JSX の `<div style={...}>` は、変更なしで動作します。HTML タグ（`div span p h1-h6 a ul li button input textarea img select ...`）は Nrl の要素に対応付けられ、CSS の宣言（オブジェクト、kebab または camel 形式、`style` 文字列のいずれか）は Nrl のプロパティに対応付けられます。`onClick/onInput/onChange` のハンドラーは `{ target: { value, checked }, value }` を受け取ります。`className`、`id`、`href` などは削除されます。Nrl に対応するものがない CSS（`position`、`font-family` など）は、開発時に警告されます。`htmlToNrl(tag, props)` と `cssToNrl(style)` で変換結果を取得できます。ビルド時のコンパイラーは HTML タグを書き換えません（実行時に変換されます）。コンパイル済みの高速パスを使うには、Nrl の種類を使ってください。

### 既存の Web フロントエンド（`smearjs/web`）

`runWeb({ html, readFile, execute })` は、従来の DOM ページ（HTML、`<style>`/`<link>` の CSS、`<script>`）を、DOM のシムの上で実行します。そのツリーは Nrl の操作ストリームに反映されます。対応しているのは `document.createElement`、`querySelector(All)`、`classList`、`style`、`dataset`、`innerHTML`、バブリングを伴う `addEventListener`、`localStorage`、`matchMedia`、オブザーバーのスタブです。スタイルシートは解析されて照合され（タグ、クラス、id、属性、コンビネーター、`:hover`/`:active`/`:focus`、`var()`、`@media`）、Nrl のプロパティに対応付けられます。`:hover` の背景は `hoverBackground` になります。`smearjs/web/node` は `loadFrontend("index.html")` と CLI を追加します。`node src/web/node.js frontend/index.html out.json` は、初期の Nrl ツリーを書き出します。返される `host` は、ネイティブ側のために `connectNrl` に渡せます。`position: absolute/fixed`、`linear-gradient`、`calc()`/`min()`/`clamp()`（パーセントと px の混在は不可）、`color-mix()`、`::before`/`::after`、フォントとテキストのスタイル、フォーカス・ポインター・スクロール・ホイールのイベント、レイアウトの読み取り（`getBoundingClientRect`。ネイティブ側から値が渡されます）をサポートします。canvas、video、変形、アニメーションはサポートしません。`createBridge`（`smearjs/web/bridge`）と `node src/web/serve.js <config.mjs>` は、ページのロジックをネイティブレンダラー向けの JSON 行ホストとして実行します。プロトコルと必要な Nrl API は `ports/cascade/NATIVE.md` にあります。
