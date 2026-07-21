import { describe, it, expect } from "vite-plus/test";

import { mount } from "@vue/test-utils";
import App from "../App.vue";
import OnlineUsers from "../components/OnlineUsers.vue";

describe("App", () => {
  it("renders the transfer workspace", () => {
    const wrapper = mount(App);
    expect(wrapper.text()).toContain("发个东西");
    expect(wrapper.text()).toContain("内容通过 WebRTC 传输");
  });

  it("explains what to do when P2P connection fails", () => {
    const wrapper = mount(OnlineUsers, {
      props: {
        users: [
          { id: "me", nickname: "本机" },
          { id: "peer", nickname: "手机" },
        ],
        meId: "me",
        peerStates: { peer: "failed" },
      },
    });

    expect(wrapper.text()).toContain("无法建立 P2P 直连，请更换网络后重试");
  });
});
