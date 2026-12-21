import { parseCourseMarkdown, type CourseLesson } from '../engine/courses';
import type { BundledContentFile } from './defaultProblems';

const INTRO_COURSE_MD = `---
id: 01-gioi-thieu
order: 1
title: Giới thiệu mạch logic số & Cổng vạn năng
summary: Tìm hiểu tín hiệu nhị phân 0/1/X, các cổng logic cơ bản và lý do cổng NAND được gọi là cổng vạn năng.
example: half-adder
problem: 01-xor-from-nand
---

# Giới thiệu mạch logic số

Trong kỹ thuật số, mọi thông tin được biểu diễn bằng các mức điện áp rời rạc gọi là **bit** (\`0\` và \`1\`):

- **Mức \`0\` (Thấp)**: tương ứng trạng thái tắt / sai logic (\`FALSE\`).
- **Mức \`1\` (Cao)**: tương ứng trạng thái bật / đúng logic (\`TRUE\`).
- **Trạng thái \`X\`**: chưa xác định, dây đang thả nổi hoặc có xung đột giữa hai nguồn lái ngược nhau.

> Mẹo thực hành: Trong LogicLab, bạn có thể nhấn đúp vào ghi chú, quét chọn nhiều linh kiện để di chuyển nhóm, hoặc bật tab **Bảng chân trị** để kiểm tra toàn bộ tổ hợp đầu vào của mạch tổ hợp.

## Các cổng logic cơ bản

Mọi mạch tổ hợp đều được xây dựng từ những cổng cơ bản sau:

| A | B | AND | OR | NAND | XOR |
|---|---|---|---|---|---|
| 0 | 0 | 0 | 0 | 1 | 0 |
| 0 | 1 | 0 | 1 | 1 | 1 |
| 1 | 0 | 0 | 1 | 1 | 1 |
| 1 | 1 | 1 | 1 | 0 | 0 |

## Vì sao cổng NAND là cổng vạn năng?

Một cổng logic được gọi là **cổng vạn năng** (*universal gate*) nếu chỉ riêng cổng đó có thể ghép lại để tạo thành mọi hàm Boolean bất kỳ (\`NOT\`, \`AND\`, \`OR\`, \`XOR\`, bộ cộng, bộ giải mã…).

\`\`\`text
NOT(A)     = NAND(A, A)
AND(A, B)  = NOT(NAND(A, B))
OR(A, B)   = NAND(NOT(A), NOT(B))
XOR(A, B)  = NAND(NAND(A, T), NAND(B, T))   với T = NAND(A, B)
\`\`\`

Nhờ tính chất này, các vi mạch thực tế thường tối ưu thiết kế xoay quanh cổng \`NAND\` (hoặc \`NOR\`) để đơn giản hoá quy trình chế tạo bán dẫn.

## Hoạt động gợi ý

1. Nhấn **▶ Mở mạch ví dụ** bên dưới để quan sát mạch \`half_adder\` (Cộng bán phần) gồm cổng \`XOR\` tính tổng \`S\` và cổng \`AND\` tính bit nhớ \`C\`.
2. Mở tab **Boolean & Verilog** ở thanh dưới để xem biểu thức đại số rút gọn và mã Verilog-2001 của mạch.
3. Nhấn **✎ Làm bài tập tương ứng** để thử thách tự dựng cổng \`XOR\` chỉ bằng 4 cổng \`NAND\`!
`;

export const DEFAULT_COURSE_FILES: BundledContentFile[] = [
  { fileName: '01-gioi-thieu.md', content: INTRO_COURSE_MD },
];

export const DEFAULT_COURSES: CourseLesson[] = DEFAULT_COURSE_FILES.map((f) =>
  parseCourseMarkdown(f.content, f.fileName.replace(/\.md$/i, '')),
);
