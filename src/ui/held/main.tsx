import { render } from "preact";

import { installChineseLocalization } from "../zh";
import { Held } from "./Held";

import "../theme.css";
import "../components.css";
import "./held.css";

render(<Held />, document.getElementById("app")!);
installChineseLocalization();
