# 设备本体词汇表

## 设备分组

可声明 `SpaceGroup` 表示直接物理空间、`SystemGroup` 表示功能系统、`MaintenanceGroup` 表示维护分组。类型和归属上限由模型声明，参见[分组类型声明](specification.md#213-分组类型声明)及[分组实例与成员](specification.md#314-分组实例与成员)。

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
