/**
 * Minimal React-compatible JSX-to-HTML test renderer used solely by the Vite consumer fixture
 * to prove the same state contract works in React TSX syntax without adding React to @xenonbrowser/design.
 */

export type Child = string | number | boolean | null | undefined | Child[];

export interface Props {
  children?: Child;
  [key: string]: unknown;
}

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const BOOLEAN_ATTRS = new Set([
  "checked",
  "disabled",
  "hidden",
  "multiple",
  "novalidate",
  "open",
  "readonly",
  "required",
  "selected",
]);

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function normalizeAttrName(name: string): string {
  if (name === "className") return "class";
  if (name === "htmlFor") return "for";
  if (name === "readOnly") return "readonly";
  if (name === "noValidate") return "novalidate";
  if (name === "tabIndex") return "tabindex";
  if (name === "maxLength") return "maxlength";
  if (name === "autoComplete") return "autocomplete";
  if (name === "inputMode") return "inputmode";
  if (name === "spellCheck") return "spellcheck";
  if (name === "strokeWidth") return "stroke-width";
  if (name === "strokeLinecap") return "stroke-linecap";
  if (name === "strokeLinejoin") return "stroke-linejoin";
  return name;
}

function renderChildren(children: Child): string {
  if (children === null || children === undefined || typeof children === "boolean") {
    return "";
  }
  if (Array.isArray(children)) {
    return children.map(renderChildren).join("");
  }
  return String(children);
}

export function Fragment(props: Props): string {
  return renderChildren(props.children);
}

export function h(type: string | ((props: Props) => string), rawProps: Props | null, ...children: Child[]): string {
  const props: Props = { ...rawProps, children };
  if (typeof type === "function") {
    return type(props);
  }

  let attrs = "";
  for (const [rawKey, rawValue] of Object.entries(rawProps ?? {})) {
    if (
      rawKey === "children" ||
      rawKey === "__self" ||
      rawKey === "__source" ||
      rawValue === undefined ||
      rawValue === null ||
      rawValue === false
    ) {
      continue;
    }
    const key = normalizeAttrName(rawKey);
    if (rawValue === true) {
      if (BOOLEAN_ATTRS.has(key) || key.startsWith("data-")) {
        attrs += ` ${key}`;
      } else {
        attrs += ` ${key}="true"`;
      }
      continue;
    }
    attrs += ` ${key}="${escapeHtml(String(rawValue))}"`;
  }

  if (VOID_ELEMENTS.has(type)) {
    return `<${type}${attrs} />`;
  }
  return `<${type}${attrs}>${renderChildren(children)}</${type}>`;
}

export namespace h {
  export namespace JSX {
    export type Element = string;
    export interface IntrinsicElements {
      [elemName: string]: Props;
    }
  }
}
