import { GOAL, LIMITS } from "../config/constants";
import { InputManager } from "../input/InputManager";
export class HudManager {
  constructor(
    readonly root: HTMLElement,
    input: InputManager,
    actions: { camera: () => void; reset: () => void; mute: () => boolean },
  ) {
    root.innerHTML = `<header class="brand"><span class="brand-symbol">▥</span><div><b>EARTHWORK</b><small>굴삭기 운전 실습 · ISO CONTROL</small></div></header>
    <details class="guide panel" open><summary>조작 가이드 <span>− / +</span></summary><div class="guide-body"><p class="eyebrow">01 / 왼쪽 조이스틱</p><p><kbd>A</kbd><kbd>D</kbd> 상부 좌 / 우 선회</p><p><kbd>W</kbd><kbd>S</kbd> 암 펴기 / 접기</p><p class="eyebrow">02 / 오른쪽 조이스틱</p><p><kbd>↑</kbd><kbd>↓</kbd> 붐 내리기 / 올리기</p><p><kbd>←</kbd><kbd>→</kbd> 버킷 퍼기 / 쏟기</p><p class="eyebrow">03 / 주행과 시점</p><p><kbd>I</kbd><kbd>K</kbd> 전진 / 후진</p><p><kbd>J</kbd><kbd>L</kbd> 하부 좌 / 우 회전</p><p><kbd>C</kbd> 시점 전환 · 마우스 드래그 / 휠</p><p class="hint">흙더미에 버킷을 낮추고 암을 접으며 퍼 올리세요. 붐을 들어 오른쪽 적재함으로 옮긴 후 버킷을 펴세요.</p><p class="hint">게임패드: 좌/우 스틱 관절 · D패드 주행 · Y 시점</p></div></details>
    <aside class="mission panel"><div class="eyebrow">작업 목표 / MATERIAL TRANSFER</div><div class="counter"><strong id="soil-count">0</strong><span>/ ${GOAL}<small>적재된 토사</small></span></div><progress id="goal-progress" max="${GOAL}" value="0"></progress><p id="mission-state">흙을 오른쪽 적재함으로 옮기세요.</p><div class="buttons"><button id="camera-button">운전석 시점 <kbd>C</kbd></button><button id="reset-button">토사 리셋</button><button id="mute-button" aria-pressed="false">소리 켜짐</button></div></aside>
    <div class="status"><i></i><span id="runtime-status">현장 준비 중</span><span id="fps">— FPS</span></div>
    <section class="telemetry panel" aria-label="관절 각도"><div class="eyebrow">LIVE TELEMETRY</div><div class="meters">${(["boom", "stick", "bucket"] as const).map((key, i) => `<div><label>${["붐", "암", "버킷"][i]}<output id="angle-${key}">0°</output></label><progress id="meter-${key}" max="1" value="0"></progress></div>`).join("")}</div><small id="contact-status">버킷을 천천히 움직이면 토사를 더 안정적으로 담을 수 있습니다.</small></section>
    <section class="touch-controls" aria-label="가상 조이스틱"><div class="joystick-group"><div class="joystick" id="left-stick" aria-label="선회 및 암 조작"><span></span></div><small>선회 / 암</small></div><div class="touch-drive"><button data-drive="1" aria-label="전진">▲</button><div><button data-steer="-1" aria-label="좌선회">◀</button><button data-drive="-1" aria-label="후진">▼</button><button data-steer="1" aria-label="우선회">▶</button></div></div><div class="joystick-group"><div class="joystick" id="right-stick" aria-label="버킷 및 붐 조작"><span></span></div><small>버킷 / 붐</small></div></section>`;
    if (window.matchMedia("(max-width:700px)").matches)
      root.querySelector<HTMLDetailsElement>(".guide")!.open = false;
    root
      .querySelector("#camera-button")!
      .addEventListener("click", actions.camera);
    root
      .querySelector("#reset-button")!
      .addEventListener("click", actions.reset);
    root.querySelector("#mute-button")!.addEventListener("click", () => {
      const muted = actions.mute(),
        button = root.querySelector<HTMLButtonElement>("#mute-button")!;
      button.textContent = muted ? "소리 꺼짐" : "소리 켜짐";
      button.setAttribute("aria-pressed", String(muted));
    });
    for (const side of ["left", "right"] as const) {
      const el = root.querySelector<HTMLElement>("#" + side + "-stick")!,
        thumb = el.querySelector<HTMLElement>("span")!;
      let pointer: number | null = null;
      const move = (e: PointerEvent) => {
        if (pointer !== e.pointerId) return;
        const r = el.getBoundingClientRect(),
          dx = (e.clientX - r.left - r.width / 2) / (r.width * 0.35),
          dy = (e.clientY - r.top - r.height / 2) / (r.height * 0.35),
          length = Math.max(1, Math.hypot(dx, dy)),
          x = dx / length,
          y = dy / length;
        thumb.style.transform = `translate(${x * 28}px,${y * 28}px)`;
        if (side === "left") {
          input.touch.turret = x;
          input.touch.stick = y;
        } else {
          input.touch.bucket = -x;
          input.touch.boom = -y;
        }
      };
      const release = () => {
        pointer = null;
        thumb.style.transform = "";
        if (side === "left") {
          input.touch.turret = 0;
          input.touch.stick = 0;
        } else {
          input.touch.bucket = 0;
          input.touch.boom = 0;
        }
      };
      el.addEventListener("pointerdown", (e) => {
        if (pointer !== null) return;
        pointer = e.pointerId;
        el.setPointerCapture(e.pointerId);
        move(e);
      });
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
      el.addEventListener("lostpointercapture", release);
      window.addEventListener("blur", release);
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>(
      "[data-drive],[data-steer]",
    )) {
      const key = button.dataset.drive ? "drive" : "steer";
      button.addEventListener("pointerdown", (e) => {
        button.setPointerCapture(e.pointerId);
        input.touch[key] = Number(button.dataset[key]);
      });
      const release = () => {
        input.touch[key] = 0;
      };
      button.addEventListener("pointerup", release);
      button.addEventListener("pointercancel", release);
      button.addEventListener("lostpointercapture", release);
    }
  }
  camera(isCab: boolean): void {
    this.root.querySelector("#camera-button")!.innerHTML = isCab
      ? "외부 시점 <kbd>C</kbd>"
      : "운전석 시점 <kbd>C</kbd>";
  }
  update(
    count: number,
    angles: { boom: number; stick: number; bucket: number },
    fps: number,
    gamepad: boolean,
    limited: boolean,
  ): void {
    this.root.querySelector("#soil-count")!.textContent = String(count);
    this.root.querySelector<HTMLProgressElement>("#goal-progress")!.value =
      count;
    this.root.querySelector("#mission-state")!.textContent =
      count >= GOAL
        ? "목표 달성! 계속 작업하거나 토사를 리셋하세요."
        : "흙을 오른쪽 적재함으로 옮기세요.";
    for (const key of ["boom", "stick", "bucket"] as const) {
      this.root.querySelector("#angle-" + key)!.textContent =
        Math.round((angles[key] * 180) / Math.PI) + "°";
      this.root.querySelector<HTMLProgressElement>("#meter-" + key)!.value =
        (angles[key] - LIMITS[key][0]) / (LIMITS[key][1] - LIMITS[key][0]);
    }
    this.root.querySelector("#fps")!.textContent = Math.round(fps) + " FPS";
    this.root.querySelector("#runtime-status")!.textContent = gamepad
      ? "게임패드 연결됨 · HAVOK"
      : "물리 엔진 작동 중 · HAVOK";
    this.root.querySelector("#contact-status")!.textContent = limited
      ? "지면 보호: 붐을 올리거나 버킷 자세를 바꾸세요."
      : "버킷을 천천히 움직이면 토사를 더 안정적으로 담을 수 있습니다.";
  }
}
