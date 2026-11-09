import { useId } from "react";

/** Static, decorative folded light. These surfaces never represent memory data. */
export function Atmosphere() {
  const prefix = `atmosphere-${useId().replace(/:/g, "")}`;
  const paint = (name: string) => `url(#${prefix}-${name})`;
  return (
    <div className="atmosphere" aria-hidden="true">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id={`${prefix}-silk`} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#0e141d" stopOpacity="0" />
            <stop offset=".3" stopColor="#8695a9" stopOpacity=".055" />
            <stop offset=".52" stopColor="#cbd5e3" stopOpacity=".28" />
            <stop offset=".59" stopColor="#edf0f6" stopOpacity=".34" />
            <stop offset=".72" stopColor="#8999af" stopOpacity=".10" />
            <stop offset="1" stopColor="#18202d" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${prefix}-reverse`} x1="0" y1="1" x2=".2" y2="0">
            <stop stopColor="#151e2b" stopOpacity="0" />
            <stop offset=".34" stopColor="#75849a" stopOpacity=".06" />
            <stop offset=".64" stopColor="#b7c4d5" stopOpacity=".23" />
            <stop offset=".76" stopColor="#e9edf5" stopOpacity=".32" />
            <stop offset=".88" stopColor="#64748c" stopOpacity=".06" />
            <stop offset="1" stopColor="#0b1019" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${prefix}-edge`} x1="0" y1="0" x2="1" y2="0">
            <stop stopColor="#8595ac" stopOpacity=".02" />
            <stop offset=".17" stopColor="#dce4ee" stopOpacity=".40" />
            <stop offset=".28" stopColor="#f0f3f8" stopOpacity=".63" />
            <stop offset=".43" stopColor="#a9b9d1" stopOpacity=".08" />
            <stop offset=".57" stopColor="#a9b9d1" stopOpacity=".035" />
            <stop offset=".78" stopColor="#edf1f7" stopOpacity=".58" />
            <stop offset=".9" stopColor="#b9c5d6" stopOpacity=".27" />
            <stop offset="1" stopColor="#74869f" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${prefix}-fold`}>
            <stop stopColor="#e4ebf5" stopOpacity=".32" />
            <stop offset=".22" stopColor="#a9b9ce" stopOpacity=".11" />
            <stop offset=".62" stopColor="#7286a3" stopOpacity=".035" />
            <stop offset="1" stopColor="#7286a3" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${prefix}-quiet`}>
            <stop stopColor="#242424" />
            <stop offset=".54" stopColor="#383838" />
            <stop offset="1" stopColor="white" />
          </radialGradient>
          <mask
            id={`${prefix}-space`}
            maskUnits="userSpaceOnUse"
            x="-200"
            y="0"
            width="1840"
            height="900"
          >
            <rect x="-200" width="1840" height="900" fill="white" />
            <ellipse
              cx="720"
              cy="380"
              rx="430"
              ry="210"
              fill={paint("quiet")}
            />
          </mask>
        </defs>
        <g mask={paint("space")}>
          {/* Back faces fan outward; separate curves converge at each soft fold. */}
          <g fill={paint("reverse")}>
            <path d="M-160 130C90 98 170 228 285 309C397 388 479 197 701 267C469 173 384 325 283 318C153 310 64 232-160 254Z" />
            <path d="M1600 123C1378 95 1291 233 1142 307C1038 360 963 274 795 334C973 286 1064 386 1170 342C1320 280 1416 233 1600 284Z" />
          </g>
          <g fill={paint("silk")}>
            <path d="M-160 86C104 102 145 244 285 316C416 383 479 347 639 378C454 381 369 391 274 332C135 247 52 191-160 220Z" />
            <path d="M-100 403C80 311 161 381 278 326C391 273 463 245 598 274C452 249 376 328 287 341C140 363 66 390-100 468Z" />
            <path d="M1600 167C1366 145 1292 248 1140 318C1015 376 942 373 790 387C984 406 1071 388 1174 340C1327 267 1430 282 1600 322Z" />
            <path d="M1517 424C1352 337 1286 380 1152 327C1044 285 977 274 875 300C1004 280 1068 351 1168 345C1305 336 1402 420 1517 490Z" />
          </g>
          <g fill="none" stroke={paint("edge")} strokeLinecap="round">
            <path
              strokeWidth=".9"
              d="M-130 108C104 102 152 250 285 316C416 382 471 345 637 378"
            />
            <path
              strokeWidth=".5"
              opacity=".6"
              d="M-130 128C110 128 175 272 285 319C406 370 473 353 596 371"
            />
            <path
              strokeWidth=".7"
              d="M-100 404C80 311 161 381 278 326C391 273 463 245 598 274"
            />
            <path
              strokeWidth=".45"
              opacity=".55"
              d="M-100 425C90 332 181 373 285 331C394 287 469 255 570 272"
            />
            <path
              strokeWidth=".9"
              d="M1600 167C1366 145 1292 248 1140 318C1015 376 942 373 790 387"
            />
            <path
              strokeWidth=".45"
              opacity=".65"
              d="M1580 189C1372 172 1280 268 1144 321C1032 366 956 378 825 387"
            />
            <path
              strokeWidth=".65"
              d="M1517 424C1352 337 1286 380 1152 327C1044 285 977 274 875 300"
            />
          </g>
          <ellipse
            cx="281"
            cy="321"
            rx="125"
            ry="37"
            fill={paint("fold")}
            transform="rotate(22 281 321)"
          />
          <ellipse
            cx="1147"
            cy="326"
            rx="135"
            ry="40"
            fill={paint("fold")}
            transform="rotate(-23 1147 326)"
          />
          {/* Low, distant folds add depth without placing light behind the input. */}
          <g opacity=".34" fill={paint("reverse")}>
            <path d="M-140 696C85 537 165 654 322 692C480 731 587 681 742 729C558 702 442 764 286 714C132 664 54 630-140 791Z" />
            <path d="M1600 620C1382 601 1296 733 1127 756C1006 773 916 728 782 784C955 745 1046 808 1171 775C1338 732 1422 724 1600 768Z" />
          </g>
          <g opacity=".22" fill="none" stroke={paint("edge")} strokeWidth=".7">
            <path d="M-140 696C85 537 165 654 322 692C480 731 587 681 742 729" />
            <path d="M1600 620C1382 601 1296 733 1127 756C1006 773 916 728 782 784" />
          </g>
        </g>
      </svg>
    </div>
  );
}
