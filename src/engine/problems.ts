import { COMPONENTS } from './components';
import { Simulator } from './simulator';
import type { Circuit, CompType, Signal, SubcircuitDef } from './types';

export interface ProblemTestStep {
  inputs: Record<string, 0 | 1>;
  expected: Record<string, 0 | 1>;
}

export interface ProblemTestCase {
  name: string;
  steps: ProblemTestStep[];
}

export type ProblemDifficulty = 'easy' | 'medium' | 'hard';

export interface ProblemDef {
  id: string;
  order: number;
  title: string;
  difficulty: ProblemDifficulty;
  description: string;
  hints?: string[];
  allowedComponents?: CompType[];
  parGates?: number;
  starterCircuit: Circuit;
  tests: ProblemTestCase[];
}

export interface TestStepFailure {
  stepIndex: number;
  compId: string;
  expected: 0 | 1;
  actual: Signal | string;
  conflict?: boolean;
}

export interface ProblemTestResult {
  name: string;
  passed: boolean;
  error?: string;
  failures: TestStepFailure[];
}

export interface ProblemGradeResult {
  passed: boolean;
  passedTests: number;
  totalTests: number;
  gateCount: number;
  parGates?: number;
  isOptimal: boolean;
  disallowedComponents: CompType[];
  missingPins: string[];
  error?: string;
  results: ProblemTestResult[];
}

function normalizeStarterCircuit(rawCircuit: unknown): Circuit {
  if (!rawCircuit || typeof rawCircuit !== 'object' || Array.isArray(rawCircuit)) {
    throw new Error('Bài tập thiếu starterCircuit hợp lệ');
  }
  const c = rawCircuit as Record<string, unknown>;
  if (!Array.isArray(c.components) || !Array.isArray(c.wires)) {
    throw new Error('starterCircuit phải có mảng components và wires');
  }
  const components = c.components.filter(
    (item: any) => item && typeof item === 'object' && !!COMPONENTS[item.type as CompType],
  );
  const out: Circuit = {
    version: 1,
    components,
    wires: c.wires,
  };
  if (c.subcircuits && typeof c.subcircuits === 'object' && !Array.isArray(c.subcircuits)) {
    out.subcircuits = c.subcircuits as Record<string, SubcircuitDef>;
  }
  return out;
}

function normalizeBitMap(raw: unknown, fieldName: string): Record<string, 0 | 1> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Trường ${fieldName} trong bước kiểm thử không hợp lệ`);
  }
  const out: Record<string, 0 | 1> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v !== 0 && v !== 1) {
      throw new Error(`Giá trị ${fieldName}.${k} phải là 0 hoặc 1`);
    }
    out[k] = v;
  }
  return out;
}

export function parseProblemJson(raw: string): ProblemDef {
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Tệp bài tập không phải đối tượng JSON hợp lệ');
  }
  if (typeof data.id !== 'string' || !data.id.trim()) {
    throw new Error('Bài tập thiếu trường id hợp lệ');
  }
  if (typeof data.title !== 'string' || !data.title.trim()) {
    throw new Error('Bài tập thiếu trường title hợp lệ');
  }
  if (!Array.isArray(data.tests) || data.tests.length === 0) {
    throw new Error('Bài tập phải có ít nhất một test case');
  }

  const tests: ProblemTestCase[] = data.tests.map((tc: any, idx: number) => {
    if (!tc || typeof tc !== 'object' || !Array.isArray(tc.steps) || tc.steps.length === 0) {
      throw new Error(`Test case #${idx + 1} không hợp lệ`);
    }
    return {
      name: typeof tc.name === 'string' && tc.name.trim() ? tc.name.trim() : `Kiểm thử ${idx + 1}`,
      steps: tc.steps.map((st: any) => ({
        inputs: normalizeBitMap(st?.inputs, 'inputs'),
        expected: normalizeBitMap(st?.expected, 'expected'),
      })),
    };
  });

  const diffRaw = data.difficulty;
  const difficulty: ProblemDifficulty =
    diffRaw === 'medium' || diffRaw === 'hard' ? diffRaw : 'easy';

  const allowedComponents = Array.isArray(data.allowedComponents)
    ? (data.allowedComponents.filter(
        (t: unknown) => typeof t === 'string' && !!COMPONENTS[t as CompType],
      ) as CompType[])
    : undefined;

  const hints = Array.isArray(data.hints)
    ? data.hints.filter((h: unknown): h is string => typeof h === 'string')
    : undefined;

  return {
    id: data.id.trim(),
    order: typeof data.order === 'number' && Number.isFinite(data.order) ? data.order : 999,
    title: data.title.trim(),
    difficulty,
    description: typeof data.description === 'string' ? data.description : '',
    ...(hints ? { hints } : {}),
    ...(allowedComponents ? { allowedComponents } : {}),
    ...(typeof data.parGates === 'number' && Number.isFinite(data.parGates)
      ? { parGates: data.parGates }
      : {}),
    starterCircuit: normalizeStarterCircuit(data.starterCircuit),
    tests,
  };
}

export function countCircuitGates(
  circuit: Circuit,
  activeSubs: Record<string, SubcircuitDef> = circuit.subcircuits ?? {},
  visited = new Set<string>(),
): number {
  let count = 0;
  for (const c of circuit.components) {
    if (c.type === 'SUBCIRCUIT') {
      const subId = c.props?.subcircuitId;
      const subDef = subId ? activeSubs[subId] : undefined;
      if (subDef && subId && !visited.has(subId)) {
        visited.add(subId);
        const childSubs = subDef.circuit.subcircuits
          ? { ...activeSubs, ...subDef.circuit.subcircuits }
          : activeSubs;
        count += countCircuitGates(subDef.circuit, childSubs, visited);
        visited.delete(subId);
      }
      continue;
    }
    const cat = COMPONENTS[c.type]?.category;
    if (cat === 'gate' || cat === 'seq') {
      count++;
    }
  }
  return count;
}

function collectDisallowedComponents(
  circuit: Circuit,
  allowed: Set<CompType>,
  activeSubs: Record<string, SubcircuitDef>,
  visitedSubs: Set<string>,
  mappedIoIds: Set<string>,
  out: Set<CompType>,
) {
  for (const c of circuit.components) {
    if (mappedIoIds.has(c.id) && (c.type === 'SWITCH' || c.type === 'BUTTON' || c.type === 'LED')) {
      continue;
    }
    if (!allowed.has(c.type)) {
      out.add(c.type);
    }
    if (c.type === 'SUBCIRCUIT' && allowed.has('SUBCIRCUIT')) {
      const subId = c.props?.subcircuitId;
      const subDef = subId ? activeSubs[subId] : undefined;
      if (subDef && subId && !visitedSubs.has(subId)) {
        visitedSubs.add(subId);
        const childSubs = subDef.circuit.subcircuits
          ? { ...activeSubs, ...subDef.circuit.subcircuits }
          : activeSubs;
        const childMapped = new Set([
          ...subDef.inputs.map((p) => p.targetCompId),
          ...subDef.outputs.map((p) => p.targetCompId),
        ]);
        collectDisallowedComponents(
          subDef.circuit,
          allowed,
          childSubs,
          visitedSubs,
          childMapped,
          out,
        );
        visitedSubs.delete(subId);
      }
    }
  }
}

export function gradeProblem(problem: ProblemDef, circuit: Circuit): ProblemGradeResult {
  const gateCount = countCircuitGates(circuit);

  // 1. Kiểm tra danh sách linh kiện được phép
  if (problem.allowedComponents && problem.allowedComponents.length > 0) {
    const allowed = new Set(problem.allowedComponents);
    const disallowedSet = new Set<CompType>();
    collectDisallowedComponents(
      circuit,
      allowed,
      circuit.subcircuits ?? {},
      new Set(),
      new Set(),
      disallowedSet,
    );
    if (disallowedSet.size > 0) {
      const disallowedComponents = Array.from(disallowedSet);
      return {
        passed: false,
        passedTests: 0,
        totalTests: problem.tests.length,
        gateCount,
        parGates: problem.parGates,
        isOptimal: false,
        disallowedComponents,
        missingPins: [],
        error: `Mạch sử dụng linh kiện không được phép: ${disallowedComponents.join(', ')}.`,
        results: [],
      };
    }
  }

  // 2. Kiểm tra sự tồn tại của các linh kiện đầu vào/đầu ra theo ID trong đề bài
  const compById = new Map(circuit.components.map((c) => [c.id, c]));
  const missingSet = new Set<string>();
  for (const tc of problem.tests) {
    for (const step of tc.steps) {
      for (const id of Object.keys(step.inputs)) {
        if (!compById.has(id)) missingSet.add(id);
      }
      for (const id of Object.keys(step.expected)) {
        if (!compById.has(id)) missingSet.add(id);
      }
    }
  }
  if (missingSet.size > 0) {
    const missingPins = Array.from(missingSet);
    return {
      passed: false,
      passedTests: 0,
      totalTests: problem.tests.length,
      gateCount,
      parGates: problem.parGates,
      isOptimal: false,
      disallowedComponents: [],
      missingPins,
      error: `Thiếu linh kiện đầu vào/đầu ra bắt buộc: ${missingPins.join(', ')}.`,
      results: [],
    };
  }

  // 3. Chạy từng bộ kiểm thử tuần tự trên Simulator độc lập
  const results: ProblemTestResult[] = [];
  let passedTests = 0;

  for (const tc of problem.tests) {
    const sim = new Simulator();
    sim.load(circuit);
    if (sim.errors.length > 0) {
      results.push({
        name: tc.name,
        passed: false,
        error: sim.errors.join(' '),
        failures: [],
      });
      continue;
    }

    const failures: TestStepFailure[] = [];
    let testError: string | undefined;

    for (let sIdx = 0; sIdx < tc.steps.length; sIdx++) {
      const step = tc.steps[sIdx];
      for (const [inpId, val] of Object.entries(step.inputs)) {
        const comp = compById.get(inpId);
        if (comp?.type === 'BUTTON') sim.setButton(inpId, val === 1);
        else if (comp?.type === 'CONST') sim.setConst(inpId, val);
        else sim.setSwitch(inpId, val === 1);
      }

      sim.runUntilStable(1000);
      if (!sim.isStable()) {
        testError = `Mạch không ổn định (dao động) ở bước ${sIdx + 1}.`;
        break;
      }

      for (const [outId, expVal] of Object.entries(step.expected)) {
        const actual = sim.getPin(outId, 'in0');
        const conflict = sim.isPinConflict(outId, 'in0');
        if (conflict || actual !== expVal) {
          failures.push({
            stepIndex: sIdx,
            compId: outId,
            expected: expVal,
            actual: conflict ? 'X (xung đột)' : actual,
            conflict,
          });
        }
      }
    }

    const tcPassed = !testError && failures.length === 0;
    if (tcPassed) passedTests++;
    results.push({
      name: tc.name,
      passed: tcPassed,
      ...(testError ? { error: testError } : {}),
      failures,
    });
  }

  const passed = passedTests === problem.tests.length && problem.tests.length > 0;
  const isOptimal = passed && problem.parGates !== undefined && gateCount <= problem.parGates;

  return {
    passed,
    passedTests,
    totalTests: problem.tests.length,
    gateCount,
    parGates: problem.parGates,
    isOptimal,
    disallowedComponents: [],
    missingPins: [],
    results,
  };
}
