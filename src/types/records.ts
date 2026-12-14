import type { Tone } from '@/constants/theme';
import type { IconKey } from '@/components/app-icon';

// ---- Frequência (SCRUM-30/33) ----
export const PRESENCA_STATUS = ['presente', 'falta', 'atraso', 'justificada'] as const;
export type PresencaStatus = (typeof PRESENCA_STATUS)[number];

export const PRESENCA_META: Record<PresencaStatus, { label: string; tone: Tone; icon: IconKey }> = {
  presente: { label: 'Presente', tone: 'green', icon: 'checkCircle' },
  falta: { label: 'Falta', tone: 'pink', icon: 'close' },
  atraso: { label: 'Atraso', tone: 'yellow', icon: 'clock' },
  justificada: { label: 'Justificada', tone: 'blue', icon: 'info' },
};

export type ChamadaRegistroInput = { aluno_id: string; status: PresencaStatus; observacao?: string };

export type HistoricoPresenca = {
  data: string;
  turma_nome: string | null;
  status: PresencaStatus;
  observacao: string | null;
};

// ---- Notificações (SCRUM-14/32/49) ----
export type NotificacaoTipo = 'frequencia' | 'comunicado' | 'ocorrencia';

export type Notificacao = {
  id: string;
  tipo: NotificacaoTipo;
  titulo: string;
  corpo: string;
  dados: Record<string, string | undefined>;
  lida_em: string | null;
  created_at: string;
};

export type NotificacaoPreferencias = {
  frequencia: boolean;
  comunicados: boolean;
  ocorrencias: boolean;
};

// ---- Comunicados (SCRUM-27) ----
export type ComunicadoStatus = 'pendente' | 'aprovado' | 'rejeitado';

export type Comunicado = {
  id: string;
  autor_id: string | null;
  titulo: string;
  corpo: string;
  aluno_id: string | null;
  turma_id: string | null;
  exige_confirmacao: boolean;
  status: ComunicadoStatus;
  motivo_rejeicao: string | null;
  created_at: string;
  /** Leitura do usuário logado. */
  minhaLeitura: { lido_em: string; confirmado_em: string | null } | null;
};

export type LeituraResumo = {
  responsavel_id: string;
  nome: string;
  lido_em: string | null;
  confirmado_em: string | null;
};

// ---- Ocorrências (SCRUM-24) ----
export const OCORRENCIA_TIPOS = ['comportamento', 'saude', 'pedagogica', 'elogio', 'outro'] as const;
export type OcorrenciaTipo = (typeof OCORRENCIA_TIPOS)[number];
export const OCORRENCIA_TIPO_LABEL: Record<OcorrenciaTipo, string> = {
  comportamento: 'Comportamento',
  saude: 'Saúde',
  pedagogica: 'Pedagógica',
  elogio: 'Elogio',
  outro: 'Outro',
};

export const GRAVIDADES = ['baixa', 'media', 'alta'] as const;
export type Gravidade = (typeof GRAVIDADES)[number];
export const GRAVIDADE_META: Record<Gravidade, { label: string; tone: Tone }> = {
  baixa: { label: 'Baixa', tone: 'green' },
  media: { label: 'Média', tone: 'yellow' },
  alta: { label: 'Alta', tone: 'pink' },
};

export type Ocorrencia = {
  id: string;
  aluno_id: string;
  autor_id: string | null;
  tipo: OcorrenciaTipo;
  gravidade: Gravidade;
  descricao: string;
  data: string;
  ciente_em: string | null;
  resolvida: boolean;
  created_at: string;
};

// ---- Relatórios (SCRUM-20/23) ----
export type RelatorioLinha = {
  aluno_id: string;
  aluno_nome: string;
  turma_id: string | null;
  turma_nome: string | null;
  aulas: number;
  presencas: number;
  faltas: number;
  justificadas: number;
  atrasos: number;
  ocorrencias: number;
};

/** Frequência considera presença, atraso e falta justificada como comparecimento abonado. */
export function percentualFrequencia(linha: Pick<RelatorioLinha, 'aulas' | 'faltas'>): number | null {
  if (linha.aulas === 0) return null;
  return Math.round(((linha.aulas - linha.faltas) / linha.aulas) * 100);
}
