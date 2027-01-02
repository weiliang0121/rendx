import { App, Node } from '@weiliang0121/rendx-engine';

const app = new App({ width: 600, height: 400 });
app.mount(container);

// 相对路径从示例页面开始解析，两张图各自加载完成后触发重绘。
const hills = Node.create('image');
hills.shape.from('../images/hills.svg', 50, 50, 200, 150);
app.scene.add(hills);

const night = Node.create('image');
night.shape.from('../images/night.svg', 300, 100, 180, 180);
app.scene.add(night);

app.requestRender();
