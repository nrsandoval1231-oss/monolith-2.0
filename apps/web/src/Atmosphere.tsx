/** Abstract light ribbons; these do not represent personal memory data. */
export function Atmosphere() {
  return (
    <div className="atmosphere" aria-hidden="true">
      <svg viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="ribbon-fill" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#E5E7EB" stopOpacity="0" />
            <stop offset=".3" stopColor="#8A8F98" stopOpacity=".08" />
            <stop offset=".53" stopColor="#E5E7EB" stopOpacity=".23" />
            <stop offset=".7" stopColor="#8A8F98" stopOpacity=".08" />
            <stop offset="1" stopColor="#3A4048" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ribbon-rim">
            <stop stopColor="#E5E7EB" stopOpacity="0" />
            <stop offset=".5" stopColor="#E5E7EB" stopOpacity=".3" />
            <stop offset="1" stopColor="#E5E7EB" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g fill="url(#ribbon-fill)" stroke="url(#ribbon-rim)" strokeWidth=".6">
          <path d="M-260 540C120 150 310 690 720 475S1230 105 1660 300L1660 340C1230 165 1120 380 720 510S100 220-260 580Z" />
          <path d="M-200 585C130 250 350 720 780 520S1280 160 1620 370L1620 390C1280 205 1130 425 780 550S130 310-200 610Z" />
          <path d="M-180 620C200 310 390 760 840 565S1300 240 1610 420L1610 435C1300 285 1190 470 840 585S200 350-180 640Z" />
        </g>
        <g fill="none" stroke="url(#ribbon-rim)" strokeWidth=".7">
          <path d="M-260 548C120 165 310 695 720 482S1230 117 1660 308" />
          <path d="M-260 557C120 185 310 702 720 491S1230 135 1660 319" />
          <path d="M-200 592C130 265 350 726 780 528S1280 175 1620 377" />
          <path d="M-200 601C130 285 350 734 780 539S1280 193 1620 385" />
          <path d="M-180 628C200 326 390 765 840 573S1300 258 1610 427" />
        </g>
      </svg>
    </div>
  );
}
