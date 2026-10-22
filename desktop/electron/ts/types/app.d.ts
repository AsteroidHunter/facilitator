// shapes shared by the app's main-process modules (global, types only)

// a cubic-bezier curve's two control points, x1, y1, x2, y2, as css writes them
type CubicBezier = [x1: number, y1: number, x2: number, y2: number];

// a terminal command of the test channel, as pure/commands.js reads it
interface TerminalCommand {
  verb: "terminal";
  op: string;
  name?: string;
  text?: string;
  id?: number;
  count?: number;
  answer?: string;
  height?: number;
  on?: boolean;
  ms?: number;
}

// an environment as a process is given it: names to values
type Environment = Record<string, string>;
