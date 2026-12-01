export const TIPOS_TESTADOS = ["NODE", "STATIC", "JAVA"] as const;
export const projectTypes = [...TIPOS_TESTADOS, "AUTO", "PYTHON", "GO", "PHP", "RUBY", "DOTNET"] as const;
export type ProjectType = (typeof projectTypes)[number];
