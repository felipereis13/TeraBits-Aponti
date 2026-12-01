import type { ProjectType } from "../project-types.js";

export type ProjectResponseDto = {
  id: string;
  nome: string;
  repositorio: string;
  branch: string;
  tipo: ProjectType;
  portaInterna: number;
  portaExterna: number;
  pastaDeSaida: string | null;
  comandoDeInicio: string | null;
  pastaRaiz: string | null;
};

export type ProjectTypeResponseDto = {
  tipo: ProjectType;
  testado: boolean;
};
