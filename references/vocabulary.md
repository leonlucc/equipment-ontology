# 设备本体词汇表

## 空间归属

保留节点标签 `Space` 表示物理空间，设备通过 `space_id` 引用空间。参见[空间归属属性](specification.md#315-空间归属属性)。

## 参考设备类型

本词汇表为资料性内容。项目可复用下列设备类型，并应根据实际语义组织继承关系。词表非穷尽，类型不要求相互互斥。

| 类型 ID | 名称 | 类型 ID | 名称 |
|---|---|---|---|
| Motor | 电动机 | Generator | 发电机 |
| StepperMotor | 步进电机 | HydraulicCylinder | 液压缸 |
| Pump | 泵 | Valve | 阀门 |
| Pipe | 管路 | Vessel | 容器 |
| Actuator | 执行器 | Transformer | 变压器 |
| Switch | 开关 | Battery | 电池 |
| Sensor | 传感器 | Controller | 控制器 |
| HeatExchanger | 换热器 | Filter | 过滤装置 |
