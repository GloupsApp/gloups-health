import Svg, { Path } from "react-native-svg";

const paths = {
  account: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 21v-2a7 7 0 0 1 14 0v2",
  back: "m14 5-7 7 7 7",
  check: "m5 12 4 4L19 6",
  checkIn:
    "M8 3h8a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm0 9 3 3 5-6",
  close: "m6 6 12 12M18 6 6 18",
  energy: "m13 2-8 12h6l-1 8 9-12h-7Z",
  focus:
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-4 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-5 0h.01",
  meals: "M4 3v6a3 3 0 0 0 6 0V3M7 3v18M18 3c-4 4-4 9 0 10v8M18 3v10",
  mood: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 14c2 3 6 3 8 0M8.5 9h.01M15.5 9h.01",
  movement:
    "m5 14 4-7 4 4 5-4M9 7l2 10 5 3M4 21l7-4M15 3.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
  next: "m10 5 7 7-7 7",
  note: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9ZM14 3v6h6M8 13h8M8 17h5",
  plus: "M12 5v14M5 12h14",
  reload:
    "M20 5v6h-6M4 19v-6h6M6.2 6.2A8 8 0 0 1 20 11M4 13a8 8 0 0 0 13.8 4.8",
  settings:
    "m10 3-.7 2.1-2 .9-2-.5L3 9l1.5 1.6v2.8L3 15l2.3 3.5 2-.5 2 .9L10 21h4l.7-2.1 2-.9 2 .5L21 15l-1.5-1.6v-2.8L21 9l-2.3-3.5-2 .5-2-.9L14 3ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  shield:
    "M12 3 4.5 6v5.5c0 4.7 4.7 8 7.5 9.5 2.8-1.5 7.5-4.8 7.5-9.5V6Zm-3.5 9 2.5 2.5 4.5-5",
  sleep: "M20.4 14A8.7 8.7 0 0 1 10 3.6 8.7 8.7 0 1 0 20.4 14Z",
} as const;

export const CompanionIcon = ({
  name,
  color,
  size = 22,
}: {
  name: keyof typeof paths;
  color: string;
  size?: number;
}) => (
  <Svg
    accessible={false}
    fill="none"
    height={size}
    viewBox="0 0 24 24"
    width={size}
  >
    <Path
      d={paths[name]}
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.7}
    />
  </Svg>
);
