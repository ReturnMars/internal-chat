import { describe, it, expect } from "vite-plus/test";

import { mount } from "@vue/test-utils";
import App from "../App.vue";

describe("App", () => {
  it("renders the transfer workspace", () => {
    const wrapper = mount(App);
    expect(wrapper.text()).toContain("发个东西");
    expect(wrapper.text()).toContain("内容通过 WebRTC 传输");
  });
});
