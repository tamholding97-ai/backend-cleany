import type { ZodTypeAny } from "zod";

// Swagger (OpenAPI 3.0) schemas for the APIs' docs, two ways:
//  - fromZod(): from the same zod rules an endpoint checks its body or query with, so the docs can't drift from
//    them: types, required fields, enums, lengths, ranges, defaults;
//  - fromExample(): from an example answer, for the endpoints described by example only: every field with its type
//    (a string, number, boolean, object or list), nullable where the example has null.
// Each API's docs builder applies them (src/docs/openapi.ts).

type Schema = Record<string, unknown>;

interface ZodDef {
  typeName: string;
  [key: string]: unknown;
}
const def = (z: ZodTypeAny) => (z as unknown as { _def: ZodDef })._def;

/** A zod (v3) schema as an OpenAPI schema */
export function fromZod(z: ZodTypeAny): Schema {
  const d = def(z);
  const description = (z as unknown as { description?: string }).description;
  const out = convert(z, d);
  return description ? { ...out, description } : out;
}

function convert(z: ZodTypeAny, d: ZodDef): Schema {
  switch (d.typeName) {
    case "ZodString": {
      const s: Schema = { type: "string" };
      for (const c of (d.checks as { kind: string; value?: number; regex?: RegExp }[]) ?? []) {
        if (c.kind === "min") s.minLength = c.value;
        if (c.kind === "max") s.maxLength = c.value;
        if (c.kind === "length") s.minLength = s.maxLength = c.value;
        if (c.kind === "email") s.format = "email";
        if (c.kind === "url") s.format = "uri";
        if (c.kind === "uuid") s.format = "uuid";
        if (c.kind === "datetime") s.format = "date-time";
        if (c.kind === "regex" && c.regex) s.pattern = c.regex.source;
      }
      return s;
    }
    case "ZodNumber": {
      const s: Schema = { type: "number" };
      for (const c of (d.checks as { kind: string; value?: number; inclusive?: boolean }[]) ?? []) {
        if (c.kind === "int") s.type = "integer";
        if (c.kind === "min") {
          s.minimum = c.value;
          if (c.inclusive === false) s.exclusiveMinimum = true;
        }
        if (c.kind === "max") {
          s.maximum = c.value;
          if (c.inclusive === false) s.exclusiveMaximum = true;
        }
      }
      return s;
    }
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodDate":
      return { type: "string", format: "date-time" };
    case "ZodLiteral":
      return { type: typeof d.value === "number" ? "number" : typeof d.value === "boolean" ? "boolean" : "string", enum: [d.value] };
    case "ZodEnum":
      return { type: "string", enum: d.values as string[] };
    case "ZodNativeEnum":
      return { enum: Object.values(d.values as object) };
    case "ZodArray": {
      const s: Schema = { type: "array", items: fromZod(d.type as ZodTypeAny) };
      if (d.minLength) s.minItems = (d.minLength as { value: number }).value;
      if (d.maxLength) s.maxItems = (d.maxLength as { value: number }).value;
      return s;
    }
    case "ZodObject": {
      const shape = (d.shape as () => Record<string, ZodTypeAny>)();
      const properties: Record<string, Schema> = {};
      const required: string[] = [];
      for (const [key, value] of Object.entries(shape)) {
        properties[key] = fromZod(value);
        if (!value.isOptional()) required.push(key);
      }
      return { type: "object", properties, ...(required.length ? { required } : {}) };
    }
    case "ZodRecord":
      return { type: "object", additionalProperties: fromZod(d.valueType as ZodTypeAny) };
    case "ZodUnion":
    case "ZodDiscriminatedUnion": {
      const options = (d.options as ZodTypeAny[] | Map<unknown, ZodTypeAny>) ?? [];
      const list = Array.isArray(options) ? options : [...options.values()];
      return { oneOf: list.map(fromZod) };
    }
    case "ZodIntersection":
      return { allOf: [fromZod(d.left as ZodTypeAny), fromZod(d.right as ZodTypeAny)] };
    case "ZodOptional":
      return fromZod(d.innerType as ZodTypeAny);
    case "ZodNullable":
      return { ...fromZod(d.innerType as ZodTypeAny), nullable: true };
    case "ZodDefault": {
      const value = (d.defaultValue as () => unknown)();
      return { ...fromZod(d.innerType as ZodTypeAny), default: value };
    }
    case "ZodEffects":
      // preprocess / transform / refine: the shape is the inner one
      return fromZod(d.schema as ZodTypeAny);
    case "ZodCatch":
    case "ZodBranded":
    case "ZodReadonly":
      return fromZod((d.innerType ?? d.type) as ZodTypeAny);
    case "ZodPipeline":
      return fromZod(d.in as ZodTypeAny);
    case "ZodLazy":
      return fromZod((d.getter as () => ZodTypeAny)());
    default:
      return {};
  }
}

/** A query's zod object as OpenAPI parameters */
export function queryParams(z: ZodTypeAny) {
  const s = fromZod(z) as { properties?: Record<string, Schema>; required?: string[] };
  return Object.entries(s.properties ?? {}).map(([name, schema]) => ({
    name,
    in: "query",
    required: (s.required ?? []).includes(name) && !("default" in schema),
    schema,
    ...(schema.description ? { description: schema.description } : {}),
  }));
}

/** An example value's schema: each field's type, null as nullable, lists by their first item */
export function fromExample(value: unknown): Schema {
  if (value === null || value === undefined) return { nullable: true };
  if (Array.isArray(value)) return { type: "array", items: value.length ? merge(value.map(fromExample)) : {} };
  switch (typeof value) {
    case "string":
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? { type: "string", format: "date-time" } : { type: "string" };
    case "number":
      return { type: Number.isInteger(value) ? "integer" : "number" };
    case "boolean":
      return { type: "boolean" };
    case "object": {
      const properties = Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, fromExample(v)]));
      return { type: "object", properties };
    }
    default:
      return {};
  }
}

/** The items of a list example as one schema: an object's fields from all of them, a number if any is fractional */
function merge(list: Schema[]): Schema {
  const first = list.find((s) => s.type) ?? list[0];
  if (first?.type === "object") {
    const properties: Record<string, Schema> = {};
    for (const s of list) for (const [k, v] of Object.entries((s.properties as Record<string, Schema>) ?? {})) properties[k] = properties[k]?.type ? properties[k] : v;
    return { type: "object", properties };
  }
  if (list.some((s) => s.type === "number")) return { type: "number" };
  return first ?? {};
}

/** Whether a schema says nothing about its fields (`{ type: "object" }` alone): one to fill in from the example */
export const isBareObject = (s: unknown) => {
  if (!s || typeof s !== "object") return false;
  const o = s as Schema;
  return o.type === "object" && !o.properties && !o.additionalProperties && !o.oneOf && !o.allOf && !o.$ref;
};
