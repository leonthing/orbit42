// 일반 서버 모듈 — 사진 업로드 공통 정리(⑪, 11/24 PO).
// 저장 전에 서버가 그림을 다시 인코딩해 메타데이터(EXIF·GPS·XMP·IPTC·주석)를 지운다. 클라이언트를 믿지 않는다.
// - 형식은 그대로(JPEG→JPEG, PNG→PNG, WebP→WebP, GIF→GIF) — 저장 키의 확장자·contentType·응답 모양이 바뀌지 않게.
// - 방향(EXIF Orientation)은 픽셀에 반영한 뒤 버린다(.rotate()).
// - 움직이는 GIF·WebP 는 프레임·지연을 지킨 채 다시 쓴다(animated: true). 움직이는 그림은 방향 값이 없으므로 돌리지 않는다.
// - 크기는 줄이지 않는다(받는 크기 한도는 각 경로의 지금 규칙 그대로).
// sharp 는 withMetadata 를 부르지 않으면 메타데이터를 넣지 않는다(lib/post-photos.ts 와 같은 원리).
import sharp from "sharp";

const LIMIT_PIXELS = 80_000_000; // 픽셀 폭탄 막기(글 사진과 같은 값)

/**
 * 그림을 다시 인코딩해 메타데이터를 지운다. 읽을 수 없는 파일이면 null(호출한 쪽이 오류 문구로 돌려줌).
 * type 은 이미 각 경로에서 허용 목록으로 거른 MIME(image/jpeg·png·webp·gif).
 */
export async function sanitizeImage(input: Buffer, type: string): Promise<Buffer | null> {
  try {
    if (type === "image/gif" || type === "image/webp") {
      const meta = await sharp(input, { animated: true, limitInputPixels: LIMIT_PIXELS }).metadata();
      const animated = (meta.pages ?? 1) > 1;
      const img = sharp(input, { animated, failOn: "error", limitInputPixels: LIMIT_PIXELS });
      const base = animated ? img : img.rotate();
      if (type === "image/gif") return await base.gif({ loop: meta.loop, delay: meta.delay }).toBuffer();
      return await base.webp({ quality: 90, loop: meta.loop, delay: meta.delay }).toBuffer();
    }
    const img = sharp(input, { failOn: "error", limitInputPixels: LIMIT_PIXELS }).rotate();
    if (type === "image/png") return await img.png().toBuffer();
    if (type === "image/jpeg") return await img.jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    return null; // 허용 목록 밖(오지 않아야 함) — 원본을 그대로 올리지 않는다
  } catch {
    return null;
  }
}

/** 화면에 돌려줄 문구(경로마다 같은 말) */
export const SANITIZE_ERROR = "사진을 읽지 못했어요. 다른 사진으로 다시 올려 주세요.";
