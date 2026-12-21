import { parseProblemJson, type ProblemDef } from '../engine/problems';

export interface BundledContentFile {
  fileName: string;
  content: string;
}

const XOR_FROM_NAND_JSON = JSON.stringify(
  {
    id: '01-xor-from-nand',
    order: 1,
    title: 'Dựng cổng XOR chỉ từ cổng NAND',
    difficulty: 'easy',
    description:
      'Hãy nối dây và sử dụng duy nhất các cổng NAND để tạo ra hàm XOR cho hai đầu vào A, B (Out = A ⊕ B). Cố gắng tối ưu số cổng xuống mức tối thiểu 4 cổng NAND.',
    hints: [
      'Biểu thức XOR: A ⊕ B = (A · ¬(A·B)) + (B · ¬(A·B)) theo De Morgan có thể viết hoàn toàn bằng NAND.',
      'Dùng cổng NAND thứ nhất tính T = ¬(A · B), sau đó đưa T cùng A và B vào hai cổng NAND tiếp theo rồi gộp kết quả bằng cổng NAND thứ 4.',
    ],
    allowedComponents: ['NAND', 'SWITCH', 'LED', 'NOTE'],
    parGates: 4,
    starterCircuit: {
      version: 1,
      components: [
        { id: 'A', type: 'SWITCH', x: 100, y: 120, rot: 0, props: { label: 'A' } },
        { id: 'B', type: 'SWITCH', x: 100, y: 240, rot: 0, props: { label: 'B' } },
        { id: 'Out', type: 'LED', x: 520, y: 180, rot: 0, props: { label: 'Out' } },
      ],
      wires: [],
    },
    tests: [
      {
        name: 'A = 0, B = 0 → Out = 0',
        steps: [{ inputs: { A: 0, B: 0 }, expected: { Out: 0 } }],
      },
      {
        name: 'A = 0, B = 1 → Out = 1',
        steps: [{ inputs: { A: 0, B: 1 }, expected: { Out: 1 } }],
      },
      {
        name: 'A = 1, B = 0 → Out = 1',
        steps: [{ inputs: { A: 1, B: 0 }, expected: { Out: 1 } }],
      },
      {
        name: 'A = 1, B = 1 → Out = 0',
        steps: [{ inputs: { A: 1, B: 1 }, expected: { Out: 0 } }],
      },
      {
        name: 'Chuỗi chuyển trạng thái liên tiếp',
        steps: [
          { inputs: { A: 0, B: 1 }, expected: { Out: 1 } },
          { inputs: { A: 1, B: 1 }, expected: { Out: 0 } },
          { inputs: { A: 1, B: 0 }, expected: { Out: 1 } },
          { inputs: { A: 0, B: 0 }, expected: { Out: 0 } },
        ],
      },
    ],
  },
  null,
  2,
);

export const DEFAULT_PROBLEM_FILES: BundledContentFile[] = [
  { fileName: '01-xor-from-nand.json', content: XOR_FROM_NAND_JSON },
];

export const DEFAULT_PROBLEMS: ProblemDef[] = DEFAULT_PROBLEM_FILES.map((f) =>
  parseProblemJson(f.content),
);
