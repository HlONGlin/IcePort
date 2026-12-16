import { render } from "preact";

import { installChineseLocalization } from "../zh";
import { Choose } from "./Choose";

import "../theme.css";
import "../components.css";
import "./choose.css";

render(<Choose />, document.getElementById("app")!);
installChineseLocalization();
