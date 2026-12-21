import { mountApp } from "../mount.js";
import { installPreviewGateway } from "./mockGateway.js";

installPreviewGateway();
mountApp({ preview: true });
