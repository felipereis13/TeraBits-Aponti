import type { ProjectResponseDto, ProjectTypeResponseDto } from "./dto/project-response.dto.js";
import { type ProjectType, TIPOS_TESTADOS } from "./project-types.js";

export function toProjectResponse(project: ProjectResponseDto): ProjectResponseDto {
  return {
    id: project.id,
    nome: project.nome,
    repositorio: project.repositorio,
    branch: project.branch,
    tipo: project.tipo,
    portaInterna: project.portaInterna,
    portaExterna: project.portaExterna,
    pastaDeSaida: project.pastaDeSaida,
    comandoDeInicio: project.comandoDeInicio,
    pastaRaiz: project.pastaRaiz,
  };
}

export function toProjectTypeResponse(tipo: ProjectType): ProjectTypeResponseDto {
  return { tipo, testado: TIPOS_TESTADOS.some((testado) => testado === tipo) };
}
