export interface CpImportedProblem {
  platform: 'leetcode' | 'codeforces';
  problem_code: string;
  title: string;
  difficulty: 'easy' | 'medium' | 'hard';
  statement: string;
  input_format: string;
  output_format: string;
  constraints_text: string;
  sample_input: string;
  sample_output: string;
  source_url: string;
  tags: string[];
  partial: boolean;
  warning: string;
}

export function importExternalCpProblem(
  platformInput: string,
  refInput: string,
  options?: { fetchImpl?: typeof fetch; cache?: unknown; signal?: AbortSignal },
): Promise<CpImportedProblem>;
