export type StudioPetFloor = 'main' | 'roof' | 'club' | 'dorm';

export interface StudioPet {
  id: string;
  name: string;
  lines: readonly [string, string, string];
  x: number;
  y: number;
  size: number;
  patrol: number;
  period: number;
  delay: number;
  facesRight?: boolean;
}

// Coordinates place the feet on the 1536 × 1024 scene artwork.
export const studioPets: Record<StudioPetFloor, readonly [StudioPet, StudioPet]> = {
  main: [
    {
      id: 'shiba', name: 'Mochi 柴犬',
      lines: ['汪！Mochi 最喜欢老板摸头啦！', '尾巴摇成螺旋桨～', '嗷呜！今天也元气满满！'],
      x: 760, y: 892, size: 66, patrol: 24, period: 9.6, delay: -1.4,
    },
    {
      id: 'calico', name: '花花 三花猫',
      lines: ['喵～三花铃铛叮铃铃响！', '咕噜咕噜，蹭蹭老板手心。', '今天也在架构室监工喵！'],
      x: 495, y: 415, size: 54, patrol: 14, period: 12.2, delay: -5.6, facesRight: true,
    },
  ],
  roof: [
    {
      id: 'husky', name: '雪球 二哈',
      lines: ['呜嗷～二哈请求老板贴贴！', '今天的云软得像棉花糖！', '想和老板一起追风！'],
      x: 260, y: 555, size: 64, patrol: 47, period: 10.6, delay: -2.1, facesRight: true,
    },
    {
      id: 'penguin', name: '企鹅 团子',
      lines: ['嘎嘎！屋顶的风好凉快呀～', '摇摇摆摆来给老板加油！', '红围巾暖呼呼的！'],
      x: 1180, y: 600, size: 55, patrol: 55, period: 12.4, delay: -7.4, facesRight: true,
    },
  ],
  club: [
    {
      id: 'golden', name: '阿金 暖男',
      lines: ['金毛贴贴！蹭蹭老板～', '叼来一颗小太阳送给你！', '汪汪！大家辛苦啦～'],
      x: 699, y: 528, size: 64, patrol: 15, period: 10.2, delay: -6.3,
    },
    {
      id: 'orange_tabby', name: '大橘 橘猫',
      lines: ['大橘为重！老板有小鱼干吗？', '喵哈哈！绿围巾最帅气啦～', '摸一下就原谅你没带罐头！'],
      x: 225, y: 903, size: 65, patrol: 28, period: 13.1, delay: -3.6, facesRight: true,
    },
  ],
  dorm: [
    {
      id: 'ragdoll', name: '奶糖 布偶',
      lines: ['喵呜～呼噜呼噜……', '蹭蹭老板手指，超粘人～', '蓝眼睛闪闪发光！'],
      x: 248, y: 868, size: 57, patrol: 38, period: 12.8, delay: -4.4, facesRight: true,
    },
    {
      id: 'british_blue', name: '胖丁 蓝猫',
      lines: ['喵呜……蝴蝶结歪了吗？', '本喵只是毛蓬，才没有胖！', '老板摸摸圆脸蛋～'],
      x: 1288, y: 868, size: 58, patrol: 29, period: 13.6, delay: -9.2,
    },
  ],
};
