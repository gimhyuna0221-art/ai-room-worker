import fs from 'node:fs/promises';
import { errorText, loadKit, check } from './runtime.mjs';

async function main() {
  const { adapter, args } = await loadKit(process.argv.slice(2));
  check(args.length === 2 && args[0] && args[1], '사용법  node send.mjs [--config 설정파일] <방ID> <글파일>');
  const [id, file] = args;
  const text = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '').trim();
  await adapter.send({ id }, text);
  console.log('전송 완료');
}

main().catch((error) => {
  console.error(errorText(error, '전송 실패. 파일과 어댑터 설정을 확인하세요.'));
  process.exitCode = 1;
});
