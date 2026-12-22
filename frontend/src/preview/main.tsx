import { mountApp } from "../mount.js";
import { installPreviewGateway } from "./installGateway.js";

installPreviewGateway();
mountApp({ preview: true });
